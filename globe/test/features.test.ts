import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pointRecord } from '../src/features.ts';
import { toSphere } from '../src/geometry.ts';

const f32 = Math.fround;

test('hi/lo positions keep a point 6 m below the eye exact to well under a millimetre in float32 shader arithmetic', () => {
	const [lon, lat, altitude] = [10.7522, 59.9139, 1e-6];
	const point = toSphere(lon, lat);
	const eye = point.map((value) => value * (1 + altitude));
	const [pointHigh, pointLow] = [pointRecord(lon, lat).slice(0, 3), pointRecord(lon, lat).slice(3)];
	const eyeHigh = eye.map(f32);
	const eyeLow = eye.map((value, k) => value - eyeHigh[k]!);
	for (let k = 0; k < 3; k++) {
		const exact = point[k]! - eye[k]!;
		// The vertex shader: (posHigh − eyeHigh) + (posLow − eyeLow), every step in float32.
		const split = f32(f32(f32(pointHigh[k]!) - f32(eyeHigh[k]!)) + f32(f32(pointLow[k]!) - f32(eyeLow[k]!)));
		const naive = f32(f32(point[k]!) - f32(eye[k]!));
		assert.ok(Math.abs(split - exact) < 1e-12, `split error ${Math.abs(split - exact)} in axis ${k}`);
		assert.ok(Math.abs(naive - exact) > Math.abs(split - exact) * 100, `naive float32 should be far worse in axis ${k}`);
	}
});
