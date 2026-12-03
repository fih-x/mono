import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pointRecord } from '../src/features.ts';
import { heatRecord } from '../src/heatmap.ts';

test('a heat record is its hi/lo position followed by the weight its attributes give', () => {
	const feature = { id: 'visit-1', geometry: { type: 'point' as const, lon: -0.1276, lat: 51.5072 }, attributes: { visitors: 30 } };
	assert.deepEqual(heatRecord(feature, (attributes) => attributes.visitors / 100), [...pointRecord(-0.1276, 51.5072), 0.3]);
});
