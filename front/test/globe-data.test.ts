import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_HEATMAPS, heatmapPixels, wheelAltitude } from '../src/globe-data.ts';

test('heatmap grids become ramp pixels: low values transparent, mid yellow, high red, bad values as 0', () => {
	const { width, height, data } = heatmapPixels([[0, 0.5, 1], [Number.NaN, 2, -1]]);
	const pixel = (k: number) => [...data.slice(4 * k, 4 * k + 4)];
	assert.deepEqual([width, height, pixel(0)[3], pixel(1), pixel(2), pixel(3)[3], pixel(4), pixel(5)[3]], [3, 2, 0, [255, 229, 25, 108], [255, 25, 13, 179], 0, [255, 25, 13, 179], 0]);
});

test('the demo heatmaps are four 64 × 64 grids of values in 0..1 that peak somewhere', () => {
	assert.deepEqual(Object.keys(DEMO_HEATMAPS), ['population', 'footfall', 'rent', 'noise']);
	for (const grid of Object.values(DEMO_HEATMAPS)) assert.deepEqual([grid.length, grid[0]!.length, grid.flat().every((value) => value >= 0 && value <= 1), Math.max(...grid.flat()) > 0.5], [64, 64, true, true]);
});

test('one wheel notch zooms noticeably, line-mode wheels too, and street level is a few notches away', () => {
	assert.ok(wheelAltitude(2, -100, 0, 800) < 1.2);
	assert.equal(wheelAltitude(2, -3, 1, 800), wheelAltitude(2, -48, 0, 800));
	let altitude = 2;
	for (let notch = 0; notch < 25; notch++) altitude = wheelAltitude(altitude, -100, 0, 800);
	assert.equal(altitude, 1e-4);
	assert.equal(wheelAltitude(9, 1000, 0, 800), 10);
});
