import { toSphere, type Camera } from './geometry.ts';

export type Scale = 'continent' | 'country' | 'city' | 'building';
// The view of a place per scale: altitude in earth radii and tilt in radians. City and building views look in at an angle.
export const VIEWS: Record<Scale, { altitude: number; tilt: number }> = {
	continent: { altitude: 1.2, tilt: 0 },
	country: { altitude: 0.25, tilt: 0 },
	city: { altitude: 0.004, tilt: 0.9 },
	building: { altitude: 0.0004, tilt: 1.1 },
};
export const FLIGHT_MS = 1500;
// How fast the camera circles a city or a building once it has arrived, in radians per second.
export const ORBIT_SPEED = 0.15;

// The camera t of the way (0..1) through a flight from `from` to a place: eased in and out, along the great circle, the
// altitude moving in log space but rising in mid-flight with the distance covered (so a long flight zooms out on its way)
// and the tilt levelling out in flight before it settles at the place's. The heading is kept.
export function flight(from: Camera, to: { lon: number; lat: number; scale: Scale }, t: number): Camera {
	const eased = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
	const [a, b] = [toSphere(from.lon, from.lat), toSphere(to.lon, Math.max(-85, Math.min(85, to.lat)))];
	const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
	const [wa, wb] = angle < 1e-9 ? [1 - eased, eased] : [Math.sin((1 - eased) * angle) / Math.sin(angle), Math.sin(eased * angle) / Math.sin(angle)];
	const [x, y, z] = [0, 1, 2].map((k) => wa * a[k]! + wb * b[k]!) as [number, number, number];
	const view = VIEWS[to.scale];
	const altitude = Math.max(Math.exp(Math.log(from.altitude) * (1 - eased) + Math.log(view.altitude) * eased), Math.sin(Math.PI * eased) * angle * 1.2);
	const tilt = eased < 0.5 ? from.tilt * (1 - 2 * eased) : view.tilt * (2 * eased - 1);
	return { ...from, lon: (Math.atan2(z, x) * 180) / Math.PI, lat: (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI, altitude, tilt };
}
