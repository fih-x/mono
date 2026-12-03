import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request, type IncomingMessage, type OutgoingHttpHeaders, type Server } from 'node:http';
import { spawnSync } from 'node:child_process';
import { connect, type AddressInfo } from 'node:net';
import { trustedProxies } from '../src/proxy.ts';
import { createBack } from '../src/server.ts';
import { createTileProxy } from '../src/tile-proxy.ts';

const TILES = createTileProxy(1 << 20, 1000);

const SEEN: { req: IncomingMessage; body: string }[] = [];
const API = createServer((req, res) => {
	let body = '';
	req.on('data', (chunk) => (body += chunk)).on('end', () => {
		SEEN.push({ req, body });
		res.writeHead(302, { Location: '/app/', 'Set-Cookie': ['a=1', 'b=2'] }).end();
	});
});

function listen(server: Server): Promise<number> {
	return new Promise((done) => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)));
}

function send(server: Server, path: string, headers: OutgoingHttpHeaders, body: Buffer): Promise<IncomingMessage> {
	const { port } = server.address() as AddressInfo;
	return new Promise((done) => request({ host: '127.0.0.1', port, path, method: 'POST', headers }, (res) => done(res.resume())).end(body));
}

let back: Server;
before(async () => {
	back = createBack('Test Name', new URL(`http://127.0.0.1:${await listen(API)}`), TILES);
	await listen(back);
});
after(() => {
	back.close();
	API.close();
});

test('requests and responses pass through; forwarded headers are set by back', async () => {
	SEEN.length = 0;
	const res = await send(back, '/api/echo?x=1', { cookie: 's=1', 'x-forwarded-for': '6.6.6.6', 'x-forwarded-port': '1', forwarded: 'for=6.6.6.6', 'x-real-ip': '6.6.6.6', 'transfer-encoding': 'chunked' }, Buffer.from('hello'));
	assert.equal(res.statusCode, 302);
	assert.equal(res.headers.location, '/app/');
	assert.deepEqual(res.headers['set-cookie'], ['a=1', 'b=2']);
	assert.equal(res.headers['x-content-type-options'], 'nosniff');
	const { req, body } = SEEN[0]!;
	assert.deepEqual([req.method, req.url, body], ['POST', '/api/echo?x=1', 'hello']);
	assert.deepEqual([req.headers.cookie, req.headers['content-length'], req.headers['transfer-encoding']], ['s=1', '5', undefined]);
	assert.equal(req.headers['x-forwarded-for'], '127.0.0.1');
	assert.deepEqual([req.headers['x-forwarded-port'], req.headers.forwarded, req.headers['x-real-ip']], [undefined, undefined, undefined]);
});

test('behind a trusted proxy, api gets the address that proxy appended; anything else gets the peer', async () => {
	const behind = createBack('Test Name', new URL(`http://127.0.0.1:${(API.address() as AddressInfo).port}`), TILES, trustedProxies('10.0.0.0/8, 127.0.0.1'));
	await listen(behind);
	SEEN.length = 0;
	for (const forwarded of ['6.6.6.6, 203.0.113.7', 'not-an-address']) await send(behind, '/api/echo', { 'x-forwarded-for': forwarded }, Buffer.alloc(0));
	behind.close();
	assert.deepEqual(['10.0.0.1', '10.0.0.2', '::1'].map((address) => trustedProxies('10.0.0.1, ::1').check(address, address.includes(':') ? 'ipv6' : 'ipv4')), [true, false, true]);
	await send(back, '/api/echo', { 'x-forwarded-for': '203.0.113.7' }, Buffer.alloc(0));
	// Trusting one other hop (compose: the gateway) leaves every other peer's X-Forwarded-For ignored.
	const otherHop = createBack('Test Name', new URL(`http://127.0.0.1:${(API.address() as AddressInfo).port}`), TILES, trustedProxies('127.0.0.2'));
	await listen(otherHop);
	await send(otherHop, '/api/echo', { 'x-forwarded-for': '203.0.113.7' }, Buffer.alloc(0));
	otherHop.close();
	assert.deepEqual(SEEN.map(({ req }) => req.headers['x-forwarded-for']), ['203.0.113.7', '127.0.0.1', '127.0.0.1', '127.0.0.1']);
});

test('back refuses to start without TRUST_PROXY; an empty one means back is the edge', () => {
	const env = { PATH: process.env.PATH, PRODUCT_NAME: 'Test Name', API_URL: 'http://127.0.0.1:1', PORT: '0' };
	const run = spawnSync(process.execPath, ['--import', 'tsx', '-e', "await import('./src/main.ts'); process.exit(0)"], { cwd: new URL('..', import.meta.url), env, encoding: 'utf8' });
	assert.match(run.stderr, /TRUST_PROXY is required/);
});

test('bodies over 1 MiB get 413 and never reach api', async () => {
	SEEN.length = 0;
	const body = Buffer.alloc(1024 * 1024 + 1);
	assert.equal((await send(back, '/api/echo', { 'content-length': body.length }, body)).statusCode, 413);
	assert.equal((await send(back, '/api/echo', { 'transfer-encoding': 'chunked' }, body)).statusCode, 413);
	assert.equal(SEEN.length, 0);
});

test('unreachable api gives 502', async () => {
	const down = createBack('Test Name', new URL('http://127.0.0.1:1'), TILES);
	await listen(down);
	assert.equal((await send(down, '/api/echo', {}, Buffer.alloc(0))).statusCode, 502);
	down.close();
});

test('a request without Host or from a reset client leaves back serving', async () => {
	const { port } = back.address() as AddressInfo;
	const socket = connect(port, '127.0.0.1');
	socket.write('GET /api/x HTTP/1.0\r\n\r\n');
	let reply = '';
	for await (const chunk of socket) reply += chunk;
	assert.match(reply, /^HTTP\/1\.1 302 /);
	const reset = connect(port, '127.0.0.1', () => reset.end('GET /api/x HTTP/1.1\r\nHost: a\r\n\r\n', () => reset.resetAndDestroy()));
	await new Promise((done) => reset.on('close', done));
	assert.equal((await send(back, '/api/echo', {}, Buffer.alloc(0))).statusCode, 302);
});

test('a client that leaves closes api\'s request too, before api answered or while it streams, and back stays up', async () => {
	// api holds the request open (as a chat reply does), or streams a first piece and keeps going; it records when it sees the close.
	const closed: string[] = [];
	const slow = createServer((req, res) => {
		res.on('close', () => closed.push(String(req.url)));
		if (req.url === '/api/streams') res.writeHead(200, { 'content-type': 'text/event-stream' }).write('data: 1\n\n');
	});
	const behind = createBack('Test Name', new URL(`http://127.0.0.1:${await listen(slow)}`), TILES, trustedProxies(''));
	const port = await listen(behind);
	for (const path of ['/api/waits', '/api/streams']) {
		const call = request({ host: '127.0.0.1', port, path, method: 'POST' }, (res) => res.once('data', () => call.destroy()));
		call.on('error', () => {});
		call.end();
		if (path === '/api/waits') setTimeout(() => call.destroy(), 100);
		for (let i = 0; i < 100 && !closed.includes(path); i++) await new Promise((done) => setTimeout(done, 10));
	}
	behind.closeAllConnections();
	behind.close();
	slow.closeAllConnections();
	slow.close();
	assert.deepEqual(closed, ['/api/waits', '/api/streams']);
	assert.equal((await send(back, '/api/echo', {}, Buffer.alloc(0))).statusCode, 302);
});
