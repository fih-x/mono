import { cameraFrame, toSphere, type Camera } from './geometry.ts';

const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

// Where a place on the surface shows in a width × height view, in pixels from the top left, as the renderer projects it
// (frameUniforms); undefined when the globe hides it or it lies behind the camera.
export function screenOf(camera: Camera, lon: number, lat: number, width: number, height: number): [number, number] | undefined {
	const [position, forward, right, up] = cameraFrame(camera);
	const point = toSphere(lon, lat);
	const toPoint = [0, 1, 2].map((k) => point[k]! - position[k]!);
	const depth = dot(toPoint, forward);
	if (depth <= 0 || dot(point, toPoint) >= 0) return undefined;
	const f = 1 / Math.tan(camera.fov / 2);
	const [x, y] = [(dot(toPoint, right) * f) / (camera.aspect * depth), (dot(toPoint, up) * f) / depth];
	return [((x + 1) / 2) * width, ((1 - y) / 2) * height];
}

// The index of the place nearest to (x, y) within `radius` pixels, or undefined: what a click on the view picks.
export function pick(camera: Camera, places: { lon: number; lat: number }[], x: number, y: number, width: number, height: number, radius: number): number | undefined {
	let [best, nearest] = [undefined as number | undefined, radius];
	places.forEach((place, index) => {
		const at = screenOf(camera, place.lon, place.lat, width, height);
		const distance = at === undefined ? Infinity : Math.hypot(at[0] - x, at[1] - y);
		if (distance <= nearest) [best, nearest] = [index, distance];
	});
	return best;
}
