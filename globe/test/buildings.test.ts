import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingMeshes, triangulate } from '../src/buildings.ts';
import { toSphere } from '../src/geometry.ts';
import { lonLatOf } from '../src/tiles.ts';

// The summed area of the triangles, to compare with the ring's.
const area = (ring: number[], triangles: number[]) => {
	let sum = 0;
	for (let k = 0; k < triangles.length; k += 3) {
		const [a, b, c] = triangles.slice(k, k + 3).map((index) => [ring[2 * index]!, ring[2 * index + 1]!]) as [number[], number[], number[]];
		sum += Math.abs((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)) / 2;
	}
	return sum;
};

test('footprints triangulate to their own area, convex or concave, in either winding', () => {
	const square = [0, 0, 2, 0, 2, 2, 0, 2, 0, 0];
	const ell = [0, 0, 3, 0, 3, 1, 1, 1, 1, 3, 0, 3, 0, 0];
	const reversed = (ring: number[]) => ring.flatMap((_, k) => (k % 2 === 0 ? [ring[ring.length - 2 - k]!, ring[ring.length - 1 - k]!] : []));
	for (const [ring, expected, count] of [[square, 4, 2], [ell, 5, 4], [reversed(ell), 5, 4]] as const) {
		const triangles = triangulate([...ring]);
		assert.deepEqual([area([...ring], triangles), triangles.length / 3], [expected, count]);
	}
});

test('collinear and repeated points add no flat triangles, and a flat ring has none', () => {
	const ring = [0, 0, 1, 0, 2, 0, 2, 0, 2, 2, 0, 2, 0, 0];
	const triangles = triangulate(ring);
	const flat = Array.from({ length: triangles.length / 3 }, (_, k) => area(ring, triangles.slice(3 * k, 3 * k + 3))).filter((value) => value === 0);
	assert.deepEqual([area(ring, triangles), flat.length], [4, 0]);
	assert.deepEqual(triangulate([0, 0, 1, 0, 2, 0, 0, 0]), []);
});

test('buildings extrude from their minimum to their render height, with edges on the outlines and sharp corners only', () => {
	const [z, x, y] = [14, 8580, 5734];
	const center = toSphere(...lonLatOf(z, x + 0.5, y + 0.5));
	const meshes = (ring: number[], properties: Record<string, number> = { render_height: 10, render_min_height: 2 }) => {
		const { faces, edges } = buildingMeshes(z, x, y, { extent: 4096, features: [{ type: 3, properties, lines: [ring] }] }, center, 5);
		return [faces.length / 3, edges.length / 7, faces];
	};
	const box = [1024, 1024, 2048, 1024, 2048, 2048, 1024, 2048, 1024, 1024];
	const [vertices, segments, faces] = meshes(box) as [number, number, Float32Array];
	const radius = (k: number) => Math.hypot(...[0, 1, 2].map((axis) => center[axis]! + faces[3 * k + axis]!));
	assert.deepEqual([vertices, segments], [4 * 6 + 2 * 3, 4 * 3]);
	assert.ok(Math.abs(radius(0) - (1 + 2 / 6_371_008.8)) < 1e-10 && Math.abs(radius(vertices - 1) - (1 + 10 / 6_371_008.8)) < 1e-10);
	// Walls along the tile clip are dropped; no height leaves only the ground outline; hidden buildings are left out.
	assert.deepEqual(meshes([0, 0, 2048, 0, 2048, 2048, 0, 2048, 0, 0]).slice(0, 2), [2 * 6 + 2 * 3, 2 * 3]);
	assert.deepEqual(meshes(box, {}).slice(0, 2), [0, 4]);
	assert.deepEqual(meshes(box, { render_height: 10, hide_3d: 1 }).slice(0, 2), [0, 0]);
	// A round tower of 36 sides turns 10° per corner: no vertical edges.
	const tower = Array.from({ length: 37 }, (_, k) => [2048 + 500 * Math.cos((k * Math.PI) / 18), 2048 + 500 * Math.sin((k * Math.PI) / 18)]).flat();
	assert.equal(meshes(tower)[1], 36 * 2);
});
