import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heatmapBounds } from '../src/heatmap.ts';

test('heatmap bounds are west, north and the inverse spans, wrapping across the antimeridian', () => {
	const image = {} as ImageBitmap;
	assert.deepEqual(heatmapBounds({ image, northWest: [-10, 60], southEast: [30, 35] }), [-10, 60, 1 / 40, 1 / 25]);
	assert.deepEqual(heatmapBounds({ image, northWest: [170, 10], southEast: [-170, -10] }), [170, 10, 1 / 20, 1 / 20]);
});
