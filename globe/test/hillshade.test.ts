import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HillshadeLayer } from '../src/hillshade.ts';
import { GRID } from '../src/terrain.ts';

test('elevation tiles load from the terrain route, upload their shading and are drawn as tile grids', async () => {
	const urls: string[] = [];
	const textures: number[] = [];
	const flat = new Uint8ClampedArray(256 * 256 * 4).map((_, k) => (k % 4 === 0 ? 128 : k % 4 === 3 ? 255 : 0));
	Object.assign(globalThis, {
		fetch: async (url: string) => (urls.push(url), new Response(new Blob([]))),
		createImageBitmap: async () => ({}),
		OffscreenCanvas: class { getContext() { return { drawImage: () => {}, getImageData: () => ({ data: flat }) }; } },
	});
	const layer = new HillshadeLayer();
	const device = { createBuffer: () => ({}), createTexture: () => ({ createView: () => ({}) }), createBindGroup: () => ({}), queue: { writeBuffer: () => {}, writeTexture: (_: unknown, data: Uint8Array) => textures.push(data.length) } };
	Object.assign(layer, { gpu: { device }, pipeline: { getBindGroupLayout: () => ({}) } });
	const draws: number[] = [];
	const pass = { setPipeline: () => {}, setBindGroup: () => {}, setIndexBuffer: () => {}, setVertexBuffer: () => {}, drawIndexed: (count: number) => draws.push(count) } as never;
	const frame = { camera: { lon: 10, lat: 45, altitude: 4, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1 }, eye: [0, 0, 5] } as never;
	layer.draw(pass, frame);
	await new Promise((done) => setTimeout(done, 5));
	layer.draw(pass, frame);
	assert.deepEqual([urls.includes('/globe/terrain/0/0/0.png'), textures.length === urls.length, textures[0], draws.length > 0, draws[0]], [true, true, 256 * 256, true, GRID * GRID * 6]);
});
