import type { Layer } from './mvt.ts';
import { lonLatOf, MAX_ZOOM, tileKey } from './tiles.ts';

export type Vec3 = [number, number, number];
// An orbit camera around the surface point (lon, lat): `altitude` earth radii away from it, tilted `tilt` radians from
// straight down and turned `heading` radians clockwise from north. Tilt and heading 0 look at the earth's centre, north up.
export type Camera = { lon: number; lat: number; altitude: number; tilt: number; heading: number; fov: number; aspect: number };

// Longitude and latitude in degrees onto the unit sphere, y towards the north pole.
export function toSphere(lon: number, lat: number): Vec3 {
	const [lambda, phi] = [(lon * Math.PI) / 180, (lat * Math.PI) / 180];
	return [Math.cos(phi) * Math.cos(lambda), Math.sin(phi), Math.cos(phi) * Math.sin(lambda)];
}

const scale = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => scale(v, 1 / Math.sqrt(dot(v, v)));

// Camera position and its forward, right and up axes, in earth radii.
export function cameraFrame(camera: Camera): [Vec3, Vec3, Vec3, Vec3] {
	const target = toSphere(camera.lon, camera.lat);
	const east = unit(cross(target, [0, 1, 0]));
	const north = cross(east, target);
	const [cosH, sinH, cosT, sinT] = [Math.cos(camera.heading), Math.sin(camera.heading), Math.cos(camera.tilt), Math.sin(camera.tilt)];
	// The horizontal direction the camera looks in, and its right.
	const ahead = add(scale(north, cosH), scale(east, sinH));
	const right = add(scale(east, cosH), scale(north, -sinH));
	const forward = add(scale(target, -cosT), scale(ahead, sinT));
	return [add(target, scale(forward, -camera.altitude)), forward, right, cross(forward, right)];
}

// A tile's corners and edge midpoints, as fractions of the tile.
const EDGE = [0, 0.5].flatMap((t) => [[t, 0], [1, t], [1 - t, 1], [0, 1 - t]]) as [number, number][];

// The tiles to draw for a camera, each at the level of detail its distance asks for, so a tilted view gets fine tiles
// nearby and coarse ones towards the horizon. From the whole world down, a tile is dropped once it lies beyond the horizon
// or outside the view cone, and split while it looks bigger than about a quarter of the view (zoomFor's density at nadir).
// The tiles of the `previous` frame keep their level until the threshold is passed by a factor √2 either way, so the small
// distance changes of an orbiting eye (turning the heading) do not switch levels back and forth.
export function visibleTiles(camera: Camera, previous: Set<string>): Set<string> {
	const [position, forward] = cameraFrame(camera);
	const distance = Math.sqrt(dot(position, position));
	const [below, horizon] = [scale(position, 1 / distance), Math.acos(1 / distance)];
	const [half, angle] = [Math.tan(camera.fov / 2), (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))))];
	const view = Math.atan(half * Math.sqrt(1 + camera.aspect ** 2));
	const split = new Set<string>();
	for (const key of previous) for (let [z, x, y] = key.split('/').map(Number) as [number, number, number]; z > 0; [z, x, y] = [z - 1, x >> 1, y >> 1]) split.add(tileKey(z - 1, x >> 1, y >> 1));
	const tiles = new Set<string>();
	const visit = (z: number, x: number, y: number) => {
		const center = toSphere(...lonLatOf(z, x + 0.5, y + 0.5));
		const radius = Math.max(...EDGE.map(([u, v]) => angle(center, toSphere(...lonLatOf(z, x + u, y + v)))));
		if (angle(center, below) - radius > horizon) return;
		const toTile = add(center, scale(position, -1));
		const [range, chord] = [Math.sqrt(dot(toTile, toTile)), 2 * Math.sin(radius / 2)];
		// Outside the view cone; a tile whose bounding sphere holds the camera is always kept.
		if (range > chord && angle(scale(toTile, 1 / range), forward) - Math.asin(chord / range) > view) return;
		const key = tileKey(z, x, y);
		if (z === MAX_ZOOM || chord / range <= 0.85 * half * (previous.has(key) ? Math.SQRT2 : split.has(key) ? Math.SQRT1_2 : 1)) tiles.add(key);
		else for (let k = 0; k < 4; k++) visit(z + 1, 2 * x + (k & 1), 2 * y + (k >> 1));
	};
	visit(0, 0, 0);
	return tiles;
}

// A tile's line segments as float32 offsets from its centre (float64, applied camera-relative per frame), 7 floats each:
// both end points and the style index. `style` picks the index for a feature, or undefined to leave it out.
export function tileSegments(z: number, x: number, y: number, layers: Map<string, Layer>, style: (layer: string, properties: Record<string, string | number>) => number | undefined): { center: Vec3; segments: Float32Array } {
	const center = toSphere(...lonLatOf(z, x + 0.5, y + 0.5));
	const values: number[] = [];
	for (const [name, layer] of layers) for (const feature of layer.features) {
		const index = style(name, feature.properties);
		if (index === undefined) continue;
		for (const line of feature.lines) {
			const points = [];
			for (let at = 0; at < line.length; at += 2) points.push(add(toSphere(...lonLatOf(z, x + line[at]! / layer.extent, y + line[at + 1]! / layer.extent)), scale(center, -1)));
			// Polygons are clipped at the tile edge (plus buffer): segments running along or beyond it are not real outlines.
			const outside = (a: number, b: number) => (a <= 0 && b <= 0) || (a >= layer.extent && b >= layer.extent);
			for (let at = 1; at < points.length; at++) {
				const [x0, y0, x1, y1] = line.slice(2 * at - 2, 2 * at + 2) as [number, number, number, number];
				if (!outside(x0, x1) && !outside(y0, y1)) values.push(...points[at - 1]!, ...points[at]!, index);
			}
		}
	}
	return { center, segments: new Float32Array(values) };
}

// The frame uniforms for the shaders, camera-relative (camera at the origin): the view-projection matrix (column-major),
// then the camera position with the occluder radius, right × tan·aspect, up × tan, and forward.
export function frameUniforms(camera: Camera): Float32Array {
	const [position, forward, right, up] = cameraFrame(camera);
	// Near: half the camera's height above the surface; far: past the horizon.
	const distance = Math.sqrt(dot(position, position));
	const [f, near, far] = [1 / Math.tan(camera.fov / 2), (distance - 1) / 2, Math.sqrt(distance ** 2 - 1) + 1];
	const view = [right, up, scale(forward, -1)];
	const projection = [[f / camera.aspect, 0, 0, 0], [0, f, 0, 0], [0, 0, far / (near - far), (near * far) / (near - far)], [0, 0, -1, 0]];
	const matrix = new Float32Array(16);
	for (let column = 0; column < 4; column++) for (let row = 0; row < 4; row++) {
		matrix[column * 4 + row] = column === 3 ? projection[row]![3]! : projection[row]!.slice(0, 3).reduce((sum, value, k) => sum + value * view[k]![column]!, 0);
	}
	const half = Math.tan(camera.fov / 2);
	// The occluder sits just inside the surface so the lines on it win the depth test.
	return new Float32Array([...matrix, ...position, 1 - 1e-3 * camera.altitude, ...scale(right, half * camera.aspect), 0, ...scale(up, half), 0, ...forward, 0]);
}
