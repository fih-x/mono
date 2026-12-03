import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BaseMapLayer } from '../src/basemap.ts';
import { stream } from '../src/tiles.ts';

test('a tile that leaves and comes back while loading is fetched, uploaded and cached once', async () => {
	const tiles: ((response: Response) => void)[] = [];
	Object.assign(globalThis, {
		fetch: (url: string, init?: { signal: AbortSignal }) => url.endsWith('/planet') ? Promise.resolve(Response.json({ tiles: ['https://t/{z}/{x}/{y}'] }))
			: new Promise((done, fail) => (init!.signal.aborted ? fail(new Error('aborted')) : (tiles.push(done), init!.signal.addEventListener('abort', () => fail(new Error('aborted')))))),
	});
	let buffers = 0;
	const layer = new BaseMapLayer();
	Object.assign(layer, { gpu: { device: { createBuffer: () => (buffers++, { destroy: () => buffers-- }), createBindGroup: () => ({}), queue: { writeBuffer: () => {} } } }, pipeline: { getBindGroupLayout: () => ({}) } });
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
	assert.deepEqual([tiles.length, layer.cache.entries.size, layer.pending.size, buffers], [3, 2, 0, 4]);
});
