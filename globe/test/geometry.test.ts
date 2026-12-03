import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraFrame, frameUniforms, tileSegments, toSphere, visibleTiles, type Camera } from '../src/geometry.ts';
import { lonLatOf, MAX_ZOOM, tileKey, tileOf, zoomFor } from '../src/tiles.ts';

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

// The tile in the set that contains (lon, lat), at whatever level it was picked.
const covering = (tiles: Set<string>, lon: number, lat: number) => Array.from({ length: MAX_ZOOM + 1 }, (_, z) => tileKey(z, ...tileOf(lon, lat, z))).find((key) => tiles.has(key));

// Where each of n×n view rays meets the sphere, in degrees; rays into the sky are left out.
function hits(camera: Camera, n: number): [number, number][] {
	const [[position, forward, right, up], half] = [cameraFrame(camera), Math.tan(camera.fov / 2)];
	const points: [number, number][] = [];
	for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
		const [u, v] = [((2 * i) / (n - 1) - 1) * half * camera.aspect, ((2 * j) / (n - 1) - 1) * half];
		const ray = [0, 1, 2].map((k) => forward[k]! + right[k]! * u + up[k]! * v);
		const length = Math.hypot(...ray);
		const b = ray.reduce((sum, value, k) => sum + (value / length) * position[k]!, 0);
		const discriminant = b * b - position.reduce((sum, value) => sum + value * value, 0) + 1;
		if (discriminant < 0 || b >= 0) continue;
		const hit = ray.map((value, k) => position[k]! + (value / length) * (-b - Math.sqrt(discriminant)));
		points.push([(Math.atan2(hit[2]!, hit[0]!) * 180) / Math.PI, (Math.asin(hit[1]!) * 180) / Math.PI]);
	}
	return points;
}

test('looking straight down, the tile under the camera is there at about zoomFor\'s level, and nothing on the far side', () => {
	for (const altitude of [0.001, 0.01, 0.1, 1]) for (const lat of [0, 52.5]) {
		const tiles = visibleTiles({ lon: 13.4, lat, altitude, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1.5 }, new Set());
		const level = Number(covering(tiles, 13.4, lat)?.split('/')[0]);
		assert.ok(Math.abs(level - zoomFor(altitude)) <= 1, `altitude ${altitude}, lat ${lat}: z${level} vs z${zoomFor(altitude)}`);
		assert.equal(covering(tiles, -166.6, -lat), undefined);
	}
});

test('tilted views up to the horizon have no gaps, with fine tiles near and coarse ones far, and stay well inside the cache', () => {
	const tilted = [[0.001, 60, 30], [0.05, 60, 0], [0.5, 60, 200], [2, 45, 90], [0.01, 0, 0], [0.0001, 85, 30], [0.01, 85, 0], [0.5, 85, 120]] as const;
	for (const [altitude, tilt, heading] of tilted) {
		const camera = { lon: 13.4, lat: 52.5, altitude, tilt: (tilt * Math.PI) / 180, heading: (heading * Math.PI) / 180, fov: Math.PI / 4, aspect: 1.5 };
		const [tiles, points] = [visibleTiles(camera, new Set()), hits(camera, 65)];
		const gaps = points.filter(([lon, lat]) => covering(tiles, lon, lat) === undefined);
		assert.deepEqual(gaps, [], `${altitude}/${tilt}/${heading}: ${gaps.length} of ${points.length} rays hit no tile`);
		assert.ok(tiles.size < 100, `${altitude}/${tilt}/${heading}: ${tiles.size} tiles`);
	}
	const slanted = { lon: 13.4, lat: 52.5, altitude: 0.05, tilt: Math.PI / 3, heading: 0, fov: Math.PI / 4, aspect: 1.5 };
	assert.ok(hits(slanted, 65).length < 65 * 65, 'the horizon is in view');
	const [near, far] = [52.5, 62].map((lat) => Number(covering(visibleTiles(slanted, new Set()), 13.4, lat)?.split('/')[0]));
	assert.ok(near! > far!, `near z${near}, far z${far}`);
	const steep = { ...slanted, altitude: 0.01, tilt: (85 * Math.PI) / 180 };
	for (const [lon, lat] of hits(steep, 3).slice(0, 1)) assert.ok(ndcOf(steep)(lon, lat)[2]! > 0, 'at the steepest tilt the controls allow, 85°, the bottom edge is clipped by the near plane');
});

test('turning the heading keeps the level of every tile that stays in view', () => {
	const level = (tiles: Set<string>, lon: number, lat: number) => Array.from({ length: MAX_ZOOM + 1 }, (_, z) => z).find((z) => tiles.has(tileKey(z, ...tileOf(lon, lat, z))));
	// Level changes of ground points around Milan over a heading sweep, with or without the previous frame.
	const changes = (altitude: number, tilt: number, sweep: number, step: number, keep: boolean) => {
		const camera = (deg: number) => ({ lon: 9.19, lat: 45.46, altitude, tilt, heading: (deg * Math.PI) / 180, fov: Math.PI / 4, aspect: 1.5 });
		let [tiles, count] = [visibleTiles(camera(0), new Set()), 0];
		for (let deg = 1; deg <= sweep; deg++) {
			const next = visibleTiles(camera(deg), keep ? tiles : new Set());
			for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) {
				const [a, b] = [level(tiles, 9.19 + i * step, 45.46 + j * step * 0.75), level(next, 9.19 + i * step, 45.46 + j * step * 0.75)];
				if (a !== undefined && b !== undefined && a !== b) count++;
			}
			tiles = next;
		}
		return count;
	};
	// Without the previous frame the orbiting eye flips levels where a tile sits near the threshold; with it, none flip, also
	// over a full turn at 12 km and a 57° tilt (mono-2's recount on #122).
	assert.deepEqual([changes(0.0003, Math.PI / 3, 90, 0.02, true), changes(0.0003, Math.PI / 3, 90, 0.02, false) > 0], [0, true]);
	assert.equal(changes(0.002, 1, 360, 0.1, true), 0);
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
