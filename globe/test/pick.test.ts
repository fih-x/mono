import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameraFrame, frameUniforms, toSphere, type Camera } from '../src/geometry.ts';
import { pick, screenOf } from '../src/pick.ts';

const CAMERA: Camera = { lon: 10, lat: 45, altitude: 2, tilt: 0, heading: 0, fov: Math.PI / 4, aspect: 1.5 };
const [W, H] = [1200, 800];

test('a place projects where the renderer draws it: the target at the centre, east to the right, north up, the far side hidden', () => {
	const [cx, cy] = screenOf(CAMERA, 10, 45, W, H)!;
	assert.ok(Math.abs(cx - W / 2) < 1e-6 && Math.abs(cy - H / 2) < 1e-6);
	const [ex, ey] = screenOf(CAMERA, 20, 45, W, H)!;
	const [nx, ny] = screenOf(CAMERA, 10, 55, W, H)!;
	assert.ok(ex > cx && Math.abs(ey - cy) < 40 && ny < cy && Math.abs(nx - cx) < 1e-6, JSON.stringify({ ex, ey, nx, ny }));
	assert.equal(screenOf(CAMERA, 190, -45, W, H), undefined);
	// Turned 90° clockwise (heading east), north lies to the left.
	assert.ok(screenOf({ ...CAMERA, heading: Math.PI / 2 }, 10, 55, W, H)![0] < W / 2);
});

test('a click picks the nearest place within the radius, and nothing beyond it or on the far side', () => {
	const places = [{ lon: 10, lat: 45 }, { lon: 11, lat: 45 }, { lon: 190, lat: -45 }];
	const [ax] = screenOf(CAMERA, 10, 45, W, H)!;
	const [bx] = screenOf(CAMERA, 11, 45, W, H)!;
	assert.equal(pick(CAMERA, places, ax + 2, H / 2 + 3, W, H, 12), 0);
	assert.equal(pick(CAMERA, places, bx - 2, H / 2, W, H, 12), 1);
	assert.equal(pick(CAMERA, places, (ax + bx) / 2, H / 2 + 200, W, H, 12), undefined);
	assert.equal(pick(CAMERA, [places[2]!], W / 2, H / 2, W, H, 2000), undefined);
});

test('the projection is the renderer\'s own: frameUniforms\' view-projection lands every place on the same pixel', () => {
	for (const camera of [CAMERA, { ...CAMERA, lon: 8.5, lat: 47.4, altitude: 0.004, tilt: 0.9, heading: 0.7 }]) {
		const [matrix, eye] = [frameUniforms(camera), cameraFrame(camera)[0]];
		for (const [lon, lat] of [[camera.lon, camera.lat], [camera.lon + 0.002, camera.lat + 0.001], [camera.lon - 0.003, camera.lat + 0.002]]) {
			const d = [...toSphere(lon!, lat!).map((value, k) => value - eye[k]!), 1];
			const [x, y, , w] = [0, 1, 2, 3].map((row) => [0, 1, 2, 3].reduce((sum, column) => sum + matrix[column * 4 + row]! * d[column]!, 0));
			const at = screenOf(camera, lon!, lat!, W, H)!;
			assert.ok(Math.abs(at[0] - ((x! / w! + 1) / 2) * W) < 1e-3 && Math.abs(at[1] - ((1 - y! / w!) / 2) * H) < 1e-3, `${lon},${lat}`);
		}
	}
});
