import assert from 'node:assert/strict';
import { test } from 'node:test';
import { elevations, GRID, hillshade, reliefFactor, shadeScale, standInWeight, tileGrid } from '../src/terrain.ts';

test('Terrarium pixels decode to metres, with the sea floor at sea level', () => {
	assert.deepEqual([...elevations(new Uint8Array([162, 144, 0, 255, 128, 0, 0, 255, 127, 0, 0, 255, 128, 0, 128, 255]))], [8848, 0, 0, 0.5]);
});

test('flat ground stays unshaded, and slopes facing away from the north-west light are darker than slopes facing it', () => {
	const grid = (height: (x: number, y: number) => number) => Float32Array.from({ length: 9 }, (_, k) => height(k % 3, Math.floor(k / 3)));
	assert.deepEqual([...hillshade(grid(() => 100), 30)], Array(9).fill(0));
	// Rising towards the south-east (x east, y south) faces the north-west light; rising towards the north-west faces away.
	const [facing, away] = [hillshade(grid((x, y) => 10 * (x + y)), 30)[4]!, hillshade(grid((x, y) => -10 * (x + y)), 30)[4]!];
	assert.deepEqual([facing, away > 50], [0, true]);
});

test('relief is true scale from z12 in and exaggerated further out, so it reads at every zoom', () => {
	assert.deepEqual([14, 12, 10, 4, 0].map(reliefFactor), [1, 1, 2, 16, 64]);
	// A z14 pixel at the equator spans ~9.6 m; a z4 one ~9.6 km, exaggerated 16× to ~600 m.
	assert.deepEqual([Math.round(shadeScale(14, 8191) * 10) / 10, Math.round(shadeScale(4, 7))], [9.6, 600]);
});

test('a tile grid spans the tile on the unit sphere, its texture coordinates running 0..1 west to east, north to south', () => {
	const { center, vertices } = tileGrid(3, 4, 2);
	const vertex = (k: number) => [...vertices.slice(5 * k, 5 * k + 5)];
	const radius = (k: number) => Math.hypot(...[0, 1, 2].map((axis) => center[axis]! + vertex(k)[axis]!));
	assert.equal(vertices.length, (GRID + 1) ** 2 * 5);
	assert.deepEqual([vertex(0).slice(3), vertex((GRID + 1) ** 2 - 1).slice(3), Math.abs(radius(0) - 1) < 1e-6, Math.abs(radius(GRID * 7) - 1) < 1e-6], [[0, 0], [1, 1], true, true]);
});

test('a coarser stand-in is shaded weaker by its extra exaggeration; wanted and finer tiles at full strength', () => {
	assert.deepEqual([standInWeight(10, 10), standInWeight(14, 10), standInWeight(8, 10), standInWeight(6, 14)], [1, 1, 0.5, 0.125]);
});
