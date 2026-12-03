import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createBack } from '../src/server.ts';

const SERVER = createBack('Test Name', new URL('http://127.0.0.1:1'));
before(() => new Promise<void>((done) => SERVER.listen(0, '127.0.0.1', done)));
after(() => SERVER.close());

function send(path: string, method = 'GET'): Promise<IncomingMessage> {
	const { port } = SERVER.address() as AddressInfo;
	return new Promise((done) => request({ host: '127.0.0.1', port, path, method }, (res) => done(res.resume())).end());
}

test('paths cannot leave landing/', async () => {
	for (const path of ['/../../back/test/outside.html', '/%2e%2e/back/test/outside.html', '/..%2fback%2ftest%2foutside.html']) {
		assert.equal((await send(path)).statusCode, 404, path);
	}
});

test('front pages map to front/dist without leaving it', async () => {
	assert.equal((await send('/app/sign-in')).headers['content-type'], 'text/html; charset=utf-8');
	assert.equal((await send('/app/style.css')).headers['content-type'], 'text/css; charset=utf-8');
	for (const path of ['/app/missing', '/app/../back/test/outside.html', '/app/%2e%2e/package.json']) {
		assert.equal((await send(path)).statusCode, 404, path);
	}
});

test('content type follows the extension allowlist', async () => {
	assert.equal((await send('/')).headers['content-type'], 'text/html; charset=utf-8');
	assert.equal((await send('/style.css')).headers['content-type'], 'text/css; charset=utf-8');
	assert.equal((await send('/README.md')).statusCode, 404);
});

test('security headers are on every response', async () => {
	for (const res of [await send('/'), await send('/missing.html'), await send('/', 'POST')]) {
		assert.match(res.headers['content-security-policy'] as string, /default-src 'self'.*frame-ancestors 'none'/);
		assert.equal(res.headers['x-content-type-options'], 'nosniff');
		assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
		assert.equal(res.headers['strict-transport-security'], 'max-age=63072000; includeSubDomains');
	}
});

test('static serving allows only GET and HEAD', async () => {
	assert.equal((await send('/', 'HEAD')).statusCode, 200);
	assert.equal((await send('/', 'POST')).statusCode, 405);
});

test('html pages carry the configured product name', async () => {
	const { port } = SERVER.address() as AddressInfo;
	const body = await (await fetch(`http://127.0.0.1:${port}/`)).text();
	assert.ok(body.includes('<title>Test Name</title>'));
	assert.ok(!body.includes('{{PRODUCT_NAME}}'));
});

test('the product name is inserted literally and HTML-escaped', async () => {
	const server = createBack('Ca$h$&<b>x</b>"', new URL('http://127.0.0.1:1'));
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const body = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)).text();
	server.close();
	assert.ok(body.includes('<title>Ca$h$&#38;&#60;b&#62;x&#60;/b&#62;&#34;</title>'));
	assert.ok(!body.includes('{{PRODUCT_NAME}}'));
});

test('only the globe document may fetch map tiles, and /globe leads there', async () => {
	const tiles = (res: IncomingMessage) => String(res.headers['content-security-policy']).includes('https://tiles.openfreemap.org');
	assert.equal(tiles(await send('/app/globe')), true);
	for (const path of ['/app/', '/app/sign-in', '/app/globe.js', '/']) assert.equal(tiles(await send(path)), false, path);
	const redirect = await send('/globe');
	assert.deepEqual([redirect.statusCode, redirect.headers.location], [302, '/app/globe']);
});
