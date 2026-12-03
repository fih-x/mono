import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pointRecord } from '../src/features.ts';
import { pinRecord, type PinStyle } from '../src/pins.ts';

test('a pin record is its hi/lo position followed by what the style makes of its attributes', () => {
	const style = (attributes: { open: boolean }): PinStyle => ({ color: attributes.open ? [0, 1, 0, 1] : [1, 0, 0, 0.5], radius: attributes.open ? 6 : 4 });
	const feature = { id: 'shop-1', geometry: { type: 'point' as const, lon: 10.75, lat: 59.91 }, attributes: { open: false } };
	assert.deepEqual(pinRecord(feature, style), [...pointRecord(10.75, 59.91), 1, 0, 0, 0.5, 4]);
	assert.equal(pinRecord(feature, style).length, 11);
});
