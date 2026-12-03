import assert from 'node:assert/strict';
import { test } from 'node:test';
import { triangulate } from '../src/buildings.ts';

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
