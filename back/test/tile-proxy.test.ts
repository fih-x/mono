import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createBack } from '../src/server.ts';
import { createTileProxy, MAX_TILE_BYTES } from '../src/tile-proxy.ts';

const layer = (name: string) => [0x1a, name.length + 4, 0x0a, name.length, ...Buffer.from(name), 0x28, 1];
const TILE = Uint8Array.from([...layer('place'), ...layer('water')]);
const clientFetch = globalThis.fetch;

// Upstream: the planet TileJSON, then tiles answered by `status` per URL; every call and its options are recorded.
function upstream(status: (url: string) => number, template = 'https://tiles.openfreemap.org/planet/build/{z}/{x}/{y}.pbf') {
	const calls: unknown[][] = [];
	mock.method(globalThis, 'fetch', async (...args: unknown[]) => {
		calls.push(args);
		return String(args[0]).endsWith('/planet') ? Response.json({ tiles: [template] }) : new Response(status(String(args[0])) === 200 ? TILE : null, { status: status(String(args[0])) });
	});
	return calls;
}

async function serve(budget: number) {
	const tiles = createTileProxy(budget, 1000);
	const server = createServer((req, res) => tiles(req.url!, String(req.headers['x-client']), res)).listen(0, '127.0.0.1').unref();
	await new Promise((done) => server.once('listening', done));
	const request = (path: string, client = 'a') => clientFetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { headers: { cookie: 'session=1', 'x-forwarded-for': '203.0.113.9', 'x-client': client } });
	return { server, request };
}

test('a tile is fetched once with nothing from the client, stripped to the drawn layers, then served from the cache', async () => {
	const calls = upstream(() => 200);
	const { server, request } = await serve(1024);
	for (let i = 0; i < 2; i++) {
		const response = await request('/globe/tiles/3/7/2.pbf');
		assert.deepEqual([response.status, response.headers.get('cache-control'), [...new Uint8Array(await response.arrayBuffer())]], [200, 'public, max-age=86400', layer('water')]);
	}
	assert.deepEqual(calls.map(([url, init]) => [url, Object.keys(init as object)]), [['https://tiles.openfreemap.org/planet', ['signal']], ['https://tiles.openfreemap.org/planet/build/3/7/2.pbf', ['signal']]]);
	server.close();
});

test('coordinates outside the tile pyramid are 400; upstream 404 stays 404, other failures are 502; the budget evicts', async () => {
	const calls = upstream((url) => (url.includes('/0/0/0') ? 404 : url.includes('/1/') ? 500 : 200));
	const { server, request } = await serve(layer('water').length);
	for (const path of ['/globe/tiles/15/0/0.pbf', '/globe/tiles/2/4/0.pbf', '/globe/tiles/2/0/4.pbf', '/globe/tiles/a/0/0.pbf', '/globe/tiles/2/0/0']) assert.equal((await request(path)).status, 400, path);
	assert.deepEqual([(await request('/globe/tiles/0/0/0.pbf')).status, (await request('/globe/tiles/0/0/0.pbf')).status, (await request('/globe/tiles/1/1/1.pbf')).status], [404, 404, 502]);
	assert.equal(calls.filter(([url]) => String(url).endsWith('/0/0/0.pbf')).length, 1);
	for (const path of ['/globe/tiles/2/1/1.pbf', '/globe/tiles/2/2/2.pbf', '/globe/tiles/2/1/1.pbf']) await (await request(path)).arrayBuffer();
	assert.equal(calls.filter(([url]) => String(url).endsWith('/2/1/1.pbf')).length, 2);
	server.close();
});

test('a TileJSON that names another host is refused, and that host is never fetched', async () => {
	const calls = upstream(() => 200, 'https://tiles.example.test/{z}/{x}/{y}.pbf');
	const { server, request } = await serve(1024);
	assert.deepEqual([(await request('/globe/tiles/0/0/0.pbf')).status, calls.length], [502, 1]);
	server.close();
});

test('each client gets 1500 upstream fetches a minute, then 429; cache hits, other clients and the next minute are unaffected', async () => {
	upstream(() => 200);
	mock.timers.enable({ apis: ['Date'], now: 120_000 });
	const { server, request } = await serve(1 << 20);
	const statuses = [];
	for (let x = 0; x <= 1500; x++) statuses.push((await request(`/globe/tiles/11/${x}/0.pbf`)).status);
	assert.deepEqual([statuses.filter((status) => status === 200).length, statuses.at(-1)], [1500, 429]);
	assert.deepEqual([(await request('/globe/tiles/11/0/0.pbf')).status, (await request('/globe/tiles/11/1600/0.pbf', 'b')).status], [200, 200]);
	mock.timers.tick(60_000);
	assert.equal((await request('/globe/tiles/11/1601/0.pbf')).status, 200);
	mock.timers.reset();
	server.close();
});

test('an unreachable or hanging upstream fails only that tile request with 502; back stays up and the next request is served', async () => {
	const fails = mock.method(globalThis, 'fetch', async () => Promise.reject(new TypeError('fetch failed')));
	const back = createBack('Test Name', new URL('http://127.0.0.1:1'), createTileProxy(1 << 20, 50)).listen(0, '127.0.0.1').unref();
	await new Promise((done) => back.once('listening', done));
	const url = `http://127.0.0.1:${(back.address() as AddressInfo).port}/globe/tiles/0/0/0.pbf`;
	assert.equal((await clientFetch(url)).status, 502);
	assert.equal((await clientFetch(url.replace('tiles/0/0/0.pbf', 'terrain/0/0/0.png'))).status, 502);
	fails.mock.restore();
	// Hangs until the timeout aborts it.
	const hangs = mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))));
	assert.equal((await clientFetch(url)).status, 502);
	hangs.mock.restore();
	upstream(() => 200);
	assert.equal((await clientFetch(url)).status, 200);
	back.close();
});

test('terrain PNGs pass through unchanged with nothing from the client; outside the pyramid is 400, upstream failure 502', async () => {
	const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
	const calls: unknown[][] = [];
	mock.method(globalThis, 'fetch', async (...args: unknown[]) => (calls.push(args), new Response(String(args[0]).includes('/1/') ? null : png, { status: String(args[0]).includes('/1/') ? 500 : 200 })));
	const { server, request } = await serve(1024);
	for (const path of ['/globe/terrain/15/0/0.png', '/globe/terrain/2/4/0.png', '/globe/terrain/2/0/0.pbf', '/globe/terrain/2/0/0']) assert.equal((await request(path)).status, 400, path);
	const response = await request('/globe/terrain/3/7/2.png');
	assert.deepEqual([response.status, response.headers.get('content-type'), [...new Uint8Array(await response.arrayBuffer())]], [200, 'image/png', [...png]]);
	assert.equal((await request('/globe/terrain/1/1/1.png')).status, 502);
	const terrarium = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
	assert.deepEqual(calls.map(([url, init]) => [url, Object.keys(init as object)]), [[`${terrarium}/3/7/2.png`, ['signal']], [`${terrarium}/1/1/1.png`, ['signal']]]);
	server.close();
});

test('an upstream body past the size cap is cut off mid-download with 502, and the next tile is served', async () => {
	let pulled = 0;
	const chunk = new Uint8Array(64 * 1024);
	// 200 MB, produced only as fast as it is read.
	const huge = () => new ReadableStream({ pull(controller) { pulled < 200e6 ? controller.enqueue(chunk) : controller.close(); pulled += chunk.length; } });
	mock.method(globalThis, 'fetch', async (url: string) => (url.endsWith('/planet') ? Response.json({ tiles: ['https://tiles.openfreemap.org/planet/b/{z}/{x}/{y}.pbf'] }) : url.includes('/14/0/') ? new Response(huge()) : new Response(TILE)));
	const { server, request } = await serve(1 << 20);
	assert.equal((await request('/globe/tiles/14/0/0.pbf')).status, 502);
	assert.ok(pulled <= MAX_TILE_BYTES + 3 * chunk.length, `read ${pulled} bytes`);
	assert.deepEqual((await request('/globe/terrain/14/0/0.png')).status, 502);
	const next = await request('/globe/tiles/3/7/2.pbf');
	assert.deepEqual([next.status, [...new Uint8Array(await next.arrayBuffer())]], [200, layer('water')]);
	mock.restoreAll();
	server.close();
});
