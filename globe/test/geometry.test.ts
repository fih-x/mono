import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tileSegments, toSphere, visibleTiles } from '../src/geometry.ts';
import { lonLatOf, tileKey, tileOf } from '../src/tiles.ts';

const EARTH_RADIUS_M = 6371008.8;

test('known points land on the unit sphere', () => {
	assert.deepEqual(toSphere(0, 0), [1, 0, 0]);
	assert.ok(Math.abs(toSphere(0, 90)[1] - 1) < 1e-12);
	assert.ok(Math.abs(toSphere(90, 0)[2] - 1) < 1e-12);
});

test('a zoom-14 vertex stays within a centimetre after float32 offsets from the tile centre', () => {
	const [x, y] = tileOf(13.4, 52.5, 14);
	const features = [{ type: 2, properties: { class: 'path' }, lines: [[0, 0, 4096, 4096]] }, { type: 2, properties: { class: 'dropped' }, lines: [[0, 0, 9, 9]] }];
	const { center, segments } = tileSegments(14, x, y, new Map([['road', { extent: 4096, features }]]), (_, properties) => (properties['class'] === 'path' ? 3 : undefined));
	assert.equal(segments.length, 7);
	const exact = toSphere(...lonLatOf(14, x + 1, y + 1));
	const error = Math.hypot(center[0] + segments[3]! - exact[0], center[1] + segments[4]! - exact[1], center[2] + segments[5]! - exact[2]);
	assert.ok(error * EARTH_RADIUS_M < 0.01, `${error * EARTH_RADIUS_M} m`);
	assert.equal(segments[6], 3);
});

test('the view sees the tile under the camera and nothing on the far side', () => {
	const tiles = visibleTiles({ lon: 13.4, lat: 52.5, altitude: 0.01, fov: Math.PI / 4, aspect: 1.5 }, 10);
	assert.ok(tiles.has(tileKey(10, ...tileOf(13.4, 52.5, 10))));
	assert.ok(!tiles.has(tileKey(10, ...tileOf(-166.6, -52.5, 10))));
	assert.ok(tiles.size > 4 && tiles.size < 64, String(tiles.size));
});

test('a far view keeps only tiles the rays actually hit', () => {
	const tiles = visibleTiles({ lon: 0, lat: 0, altitude: 3, fov: Math.PI / 4, aspect: 1.5 }, 2);
	assert.ok([...tiles].every((key) => /^2\/[0-3]\/[0-3]$/.test(key)), [...tiles].join(' '));
});
