import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flight, VIEWS } from '../src/flight.ts';

const ZURICH = { lon: 8.5417, lat: 47.3769, altitude: 2, tilt: 0.3, heading: 0.5, fov: Math.PI / 4, aspect: 1 };
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test('a flight starts at the camera and ends centred on the place at its scale view, keeping the heading', () => {
	const start = flight(ZURICH, { lon: -74, lat: 40.7, scale: 'city' }, 0);
	const end = flight(ZURICH, { lon: -74, lat: 40.7, scale: 'city' }, 1);
	assert.ok(close(start.lon, ZURICH.lon) && close(start.lat, ZURICH.lat) && close(start.altitude, 2) && close(start.tilt, 0.3));
	assert.ok(close(end.lon, -74) && close(end.lat, 40.7) && close(end.altitude, VIEWS.city.altitude) && close(end.tilt, VIEWS.city.tilt) && end.heading === 0.5);
});

test('flights ease in and out, level the view mid-way and zoom out over long distances only', () => {
	const near = { ...ZURICH, altitude: 0.004 };
	const across = flight(near, { lon: -74, lat: 40.7, scale: 'city' }, 0.5);
	const nextDoor = flight(near, { lon: 8.55, lat: 47.38, scale: 'city' }, 0.5);
	const quarter = flight(near, { lon: -74, lat: 40.7, scale: 'city' }, 0.25);
	assert.deepEqual([across.altitude > 1, nextDoor.altitude < 0.01, across.tilt, quarter.lon > 8.5417 - (8.5417 + 74) / 4], [true, true, 0, true]);
});
