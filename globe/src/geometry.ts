import type { Layer } from './mvt.ts';
import { lonLatOf, tileKey, tileOf } from './tiles.ts';

export type Vec3 = [number, number, number];
// An orbit camera: it sits `altitude` earth radii above (lon, lat), looks at the earth's centre, north up.
export type Camera = { lon: number; lat: number; altitude: number; fov: number; aspect: number };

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
	const position = scale(toSphere(camera.lon, camera.lat), 1 + camera.altitude);
	const forward = unit(scale(position, -1));
	const right = unit(cross([0, 1, 0], forward));
	return [position, forward, right, cross(forward, right)];
}

// The tiles at zoom z that a 17×17 grid of view rays hits on the sphere.
export function visibleTiles(camera: Camera, z: number): Set<string> {
	const [position, forward, right, up] = cameraFrame(camera);
	const half = Math.tan(camera.fov / 2);
	const tiles = new Set<string>();
	for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) {
		const ray = unit(add(forward, add(scale(right, (i / 8 - 1) * half * camera.aspect), scale(up, (j / 8 - 1) * half))));
		const b = dot(position, ray);
		const discriminant = b * b - dot(position, position) + 1;
		if (discriminant < 0) continue;
		const hit = add(position, scale(ray, -b - Math.sqrt(discriminant)));
		tiles.add(tileKey(z, ...tileOf((Math.atan2(hit[2], hit[0]) * 180) / Math.PI, (Math.asin(hit[1]) * 180) / Math.PI, z)));
	}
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
	const [f, near] = [1 / Math.tan(camera.fov / 2), camera.altitude / 2];
	const far = Math.sqrt((1 + camera.altitude) ** 2 - 1) + 1;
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
