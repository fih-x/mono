import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BaseMapLayer } from '../src/basemap.ts';
import { stream } from '../src/tiles.ts';

test('a tile that leaves and comes back while loading is fetched, uploaded and cached once', async () => {
	const tiles: ((response: Response) => void)[] = [];
	Object.assign(globalThis, {
		fetch: (url: string, init?: { signal: AbortSignal }) => url.endsWith('/tiles.json') ? Promise.resolve(Response.json({ tiles: ['https://t/{z}/{x}/{y}'] }))
			: new Promise((done, fail) => (init!.signal.aborted ? fail(new Error('aborted')) : (tiles.push(done), init!.signal.addEventListener('abort', () => fail(new Error('aborted')))))),
	});
	let buffers = 0;
	const layer = new BaseMapLayer();
	Object.assign(layer, { gpu: { device: { createBuffer: () => (buffers++, { destroy: () => buffers-- }), createBindGroup: () => ({}), queue: { writeBuffer: () => {} } } }, pipeline: { getBindGroupLayout: () => ({}) }, facePipeline: { getBindGroupLayout: () => ({}) } });
	const tick = () => new Promise((done) => setTimeout(done, 5));
	const want = (...keys: string[]) => stream(new Set(keys), layer.cache, layer.pending, (key, signal) => layer.load(key, signal));
	// Left while its tile URL was still unknown: the stale load must not end the new load's wait.
	want('1/0/0');
	want();
	want('1/0/0');
	await tick();
	want('1/0/0');
	tiles.forEach((done) => done(new Response(new Uint8Array())));
	await tick();
	// Left while its body was being read: the stale load must not upload.
	want('1/1/0');
	await tick();
	tiles.at(-1)!(new Response(new Uint8Array()));
	want();
	want('1/1/0');
	await tick();
	tiles.at(-1)!(new Response(new Uint8Array()));
	await tick();
	assert.deepEqual([tiles.length, layer.cache.entries.size, layer.pending.size, buffers], [3, 2, 0, 6]);
});

test('a failed tile waits 10 s before it is fetched again', async () => {
	let [fetches, clock] = [0, 0];
	Object.assign(globalThis, { fetch: async (url: string) => (url.endsWith('/tiles.json') ? Response.json({ tiles: ['https://t/{z}/{x}/{y}'] }) : (fetches++, new Response(null, { status: 503 }))) });
	const realNow = Date.now;
	Date.now = () => clock;
	const layer = new BaseMapLayer();
	const want = () => stream(layer.retryable(new Set(['1/0/0'])), layer.cache, layer.pending, (key, signal) => layer.load(key, signal));
	const tick = () => new Promise((done) => setTimeout(done, 5));
	want();
	await tick();
	want();
	clock = 9_999;
	want();
	await tick();
	assert.equal(fetches, 1);
	clock = 10_000;
	want();
	await tick();
	Date.now = realNow;
	assert.equal(fetches, 2);
});

test('drawing a stand-in tile refreshes it in the LRU, so it is not evicted while it stands in', () => {
	Object.assign(globalThis, { fetch: () => new Promise(() => {}) });
	const layer = new BaseMapLayer();
	const tile = { count: 0 } as never;
	layer.cache.set('0/0/0', tile);
	layer.cache.set('9/0/0', tile);
	const pass = { setPipeline: () => {}, setBindGroup: () => {}, setVertexBuffer: () => {}, draw: () => {} } as never;
	layer.draw(pass, { camera: { lon: 10, lat: 45, altitude: 2, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1 }, zoom: 3 } as never);
	assert.deepEqual([...layer.cache.entries.keys()], ['9/0/0', '0/0/0']);
});

test('zooming in keeps loading the whole-world tile and the ancestors of the visible tiles', () => {
	Object.assign(globalThis, { fetch: () => new Promise(() => {}) });
	const layer = new BaseMapLayer();
	const pass = { setPipeline: () => {}, setBindGroup: () => {} } as never;
	const camera = { lon: 10, lat: 45, altitude: 2, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1 };
	layer.draw(pass, { camera } as never);
	const parents = [...layer.pending.keys()].filter((key) => key.startsWith('3/'));
	layer.draw(pass, { camera: { ...camera, altitude: 0.5 } } as never);
	assert.deepEqual([parents.length > 0, parents.filter((key) => !layer.pending.has(key)), layer.pending.has('0/0/0')], [true, [], true]);
});

test('the whole-world tile is fetched at high priority and every other tile at low priority', async () => {
	const priorities = new Map<string, string>();
	Object.assign(globalThis, { fetch: (url: string, init?: RequestInit) => (url.endsWith('/tiles.json') ? Promise.resolve(Response.json({ tiles: ['{z}/{x}/{y}'] })) : (priorities.set(url, init!.priority!), new Promise(() => {}))) });
	const layer = new BaseMapLayer();
	stream(new Set(['0/0/0', '3/4/2']), layer.cache, layer.pending, (key, signal) => layer.load(key, signal));
	await new Promise((done) => setTimeout(done, 5));
	assert.deepEqual(Object.fromEntries(priorities), { '0/0/0': 'high', '3/4/2': 'low' });
});

test('cached tiles that come into view fade in rather than appear at once', () => {
	Object.assign(globalThis, { fetch: () => new Promise(() => {}) });
	const layer = new BaseMapLayer();
	Object.assign(layer, { gpu: { device: { queue: { writeBuffer: () => {} } } } });
	for (const key of ['0/0/0', '1/0/0', '1/1/0', '1/0/1', '1/1/1']) layer.cache.set(key, { center: [0, 0, 0], segments: key, count: 1, ready: 0, faceCount: 0 } as never);
	const drawn: string[] = [];
	const pass = { setPipeline: () => {}, setBindGroup: () => {}, setVertexBuffer: (_: number, key: string) => drawn.push(key), draw: () => {} } as never;
	layer.draw(pass, { camera: { lon: 10, lat: 45, altitude: 4, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1 }, zoom: 1, eye: [0, 0, 3] } as never);
	assert.deepEqual(drawn, ['0/0/0']);
});

test('tiles shown in full stay drawn when a neighbour in view is missing again, as when the view turns', () => {
	Object.assign(globalThis, { fetch: () => new Promise(() => {}) });
	const [layer, now] = [new BaseMapLayer(), performance.now];
	Object.assign(layer, { gpu: { device: { queue: { writeBuffer: () => {} } } } });
	for (const key of ['0/0/0', '1/0/0', '1/1/0', '1/0/1', '1/1/1']) layer.cache.set(key, { center: [0, 0, 0], segments: key, count: 1, ready: 0, faceCount: 0 } as never);
	const drawn: string[] = [];
	const pass = { setPipeline: () => {}, setBindGroup: () => {}, setVertexBuffer: (_: number, key: string) => drawn.push(key), draw: () => {} } as never;
	const frame = { camera: { lon: 10, lat: 45, altitude: 4, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1 }, zoom: 1, eye: [0, 0, 3] } as never;
	for (const t of [0, 1000]) (performance.now = () => t), layer.draw(pass, frame);
	layer.cache.entries.delete('1/1/1');
	drawn.length = 0;
	layer.draw(pass, frame);
	performance.now = now;
	assert.deepEqual(drawn.filter((key) => key.startsWith('1/')).sort(), ['1/0/0', '1/0/1', '1/1/0']);
	// The frame's visible tiles are kept for the next one, which holds their levels (visibleTiles).
	assert.deepEqual([...layer.visible].sort(), ['1/0/0', '1/0/1', '1/1/0', '1/1/1']);
});

test('every building face is drawn before any line, since lines write no depth to protect them', () => {
	Object.assign(globalThis, { fetch: () => new Promise(() => {}) });
	const layer = new BaseMapLayer();
	Object.assign(layer, { gpu: { device: { queue: { writeBuffer: () => {} } } } });
	for (const key of ['0/0/0', '1/0/0', '1/1/0', '1/0/1', '1/1/1']) layer.cache.set(key, { center: [0, 0, 0], count: 1, faceCount: 3, ready: 0 } as never);
	// In view since long ago, so every fade has ended.
	for (const key of ['1/0/0', '1/1/0', '1/0/1', '1/1/1']) layer.since.set(key, 0);
	const draws: number[] = [];
	const pass = { setPipeline: () => {}, setBindGroup: () => {}, setVertexBuffer: () => {}, draw: (count: number) => draws.push(count) } as never;
	layer.draw(pass, { camera: { lon: 10, lat: 45, altitude: 2, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1 }, zoom: 1, eye: [0, 0, 3] } as never);
	assert.deepEqual([draws.length > 2, draws.indexOf(6) === draws.lastIndexOf(3) + 1, draws.slice(draws.indexOf(6)).every((count) => count === 6)], [true, true, true]);
});
