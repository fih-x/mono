import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraFrame, frameUniforms, tileSegments, toSphere, visibleTiles, type Camera } from '../src/geometry.ts';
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
	const tiles = visibleTiles({ lon: 13.4, lat: 52.5, altitude: 0.01, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1.5 }, 10);
	assert.ok(tiles.has(tileKey(10, ...tileOf(13.4, 52.5, 10))));
	assert.ok(!tiles.has(tileKey(10, ...tileOf(-166.6, -52.5, 10))));
	assert.ok(tiles.size > 4 && tiles.size < 64, String(tiles.size));
});

test('a far view keeps only tiles the rays actually hit', () => {
	const tiles = visibleTiles({ lon: 0, lat: 0, altitude: 3, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1.5 }, 2);
	assert.ok([...tiles].every((key) => /^2\/[0-3]\/[0-3]$/.test(key)), [...tiles].join(' '));
});

// The normalised device coordinates of (lon, lat) on the surface for a camera.
const ndcOf = (camera: Camera) => (lon: number, lat: number) => {
	const m = frameUniforms(camera);
	const p = toSphere(lon, lat).map((value, k) => value - m[16 + k]!);
	const clip = [0, 1, 2, 3].map((row) => m[row]! * p[0]! + m[4 + row]! * p[1]! + m[8 + row]! * p[2]! + m[12 + row]!);
	return clip.slice(0, 3).map((value) => value / clip[3]!);
};
const BERLIN = { lon: 13.4, lat: 52.5, altitude: 0.5, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1.5 };

test('the view is centred under the camera, east is right, north is up, and depth stays in range', () => {
	const ndc = ndcOf(BERLIN);
	const [centre, east, north] = [ndc(13.4, 52.5), ndc(17, 52.5), ndc(13.4, 56)];
	assert.ok(Math.abs(centre[0]!) < 1e-6 && Math.abs(centre[1]!) < 1e-6 && centre[2]! > 0 && centre[2]! < 1, centre.join(' '));
	assert.ok(east[0]! > 0.05 && Math.abs(east[1]!) < Math.abs(east[0]!), `east ${east.join(' ')}`);
	assert.ok(north[1]! > 0.05 && Math.abs(north[0]!) < 1e-6, `north ${north.join(' ')}`);
});

test('without tilt the camera sits straight above its point and looks at the earth centre, as before tilt existed', () => {
	const [position, forward, right, up] = cameraFrame(BERLIN);
	const above = toSphere(13.4, 52.5).map((value) => value * 1.5);
	const [lon, lat] = [(13.4 * Math.PI) / 180, (52.5 * Math.PI) / 180];
	const north = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), -Math.sin(lat) * Math.sin(lon)];
	const expected = [above, above.map((value) => -value / 1.5), [-Math.sin(lon), 0, Math.cos(lon)], north];
	for (const [k, vector] of [position, forward, right, up].entries()) assert.ok(vector.every((value, i) => Math.abs(value - expected[k]![i]!) < 1e-12), `${k}: ${vector.join(' ')}`);
});

test('a tilted camera keeps its point centred and sees the horizon ahead; heading turns north with it', () => {
	const tilted = ndcOf({ ...BERLIN, altitude: 0.05, tilt: Math.PI / 3 });
	const [centre, ahead, behind] = [tilted(13.4, 52.5), tilted(13.4, 53.5), tilted(13.4, 51.5)];
	assert.ok(Math.abs(centre[0]!) < 1e-6 && Math.abs(centre[1]!) < 1e-6 && centre[2]! > 0 && centre[2]! < 1, centre.join(' '));
	// Looking north at a slant: a degree north lands higher and farther than a degree south, which lands lower and nearer.
	assert.ok(ahead[1]! > 0 && behind[1]! < 0 && ahead[2]! > centre[2]! && behind[2]! < centre[2]!, `${ahead.join(' ')} / ${behind.join(' ')}`);
	assert.ok(ahead[1]! < -behind[1]!, 'the far side is foreshortened');
	const east = ndcOf({ ...BERLIN, heading: Math.PI / 2 });
	assert.ok(east(13.4, 56)[0]! < -0.05 && east(17, 52.5)[1]! > 0.05, 'heading east puts north on the left and east at the top');
});

test('segments along or beyond the tile edge are left out, segments into the tile stay', () => {
	const ring = [0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0];
	const lines = [ring, [-64, -64, 4160, -64], [100, 100, 4160, 200], [100, 100, 200, 300]];
	const { segments } = tileSegments(3, 4, 2, new Map([['water', { extent: 4096, features: [{ type: 3, properties: {}, lines }] }]]), () => 0);
	assert.equal(segments.length / 7, 2);
});
