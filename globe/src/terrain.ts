import { toSphere, type Vec3 } from './geometry.ts';
import { lonLatOf } from './tiles.ts';

// Terrarium elevation tiles (AWS open data, through the back's same-origin proxy): 256 px PNGs whose pixels encode metres.
export const TERRAIN = '/globe/terrain/{z}/{x}/{y}.png';
// The light for the shading: from the north-west, 45° above the horizon (the cartographic convention).
const [AZIMUTH, ALTITUDE] = [(315 * Math.PI) / 180, Math.PI / 4];
// Cells per side of the grid a tile's shading is laid on: fine enough that its chords stay above the globe's occluder.
export const GRID = 32;

const EARTH_CIRCUMFERENCE_M = 40_075_016.7;

// Vertical exaggeration for the shading: true scale from z12 down to the street, doubling every two zoom levels out, so
// relief still reads at country and globe scale, where a pixel spans kilometres and real slopes look flat.
export function reliefFactor(z: number): number {
	return 2 ** (Math.max(0, 12 - z) / 2);
}

// How strongly a tile's shading is drawn while the view wants level `zoom`: a coarser stand-in was shaded with more
// exaggeration than the wanted level, so it is weakened in proportion and its seams with loaded tiles stay faint.
export function standInWeight(tileZ: number, zoom: number): number {
	return Math.min(1, reliefFactor(zoom) / reliefFactor(tileZ));
}

// The metres per pixel to shade a 256 px tile row at (z, y) with, exaggeration included (Web Mercator: cos(latitude)).
export function shadeScale(z: number, y: number): number {
	const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)));
	return (EARTH_CIRCUMFERENCE_M * Math.cos(lat)) / 2 ** z / 256 / reliefFactor(z);
}

// Heights in metres from Terrarium RGBA pixels: R·256 + G + B/256 − 32768. The sea floor is flattened to sea level, so
// only land is shaded.
export function elevations(rgba: Uint8ClampedArray | Uint8Array): Float32Array {
	const heights = new Float32Array(rgba.length / 4);
	for (let k = 0; k < heights.length; k++) heights[k] = Math.max(0, rgba[4 * k]! * 256 + rgba[4 * k + 1]! + rgba[4 * k + 2]! / 256 - 32768);
	return heights;
}

// Shading of a square height grid (row-major, north row first) at true scale: how much each pixel darkens, 0 (lit as
// flat ground or brighter) to 255 (facing fully away from the light). Edge pixels use their nearest neighbours.
export function hillshade(heights: Float32Array, metresPerPixel: number): Uint8Array {
	const size = Math.sqrt(heights.length);
	const at = (x: number, y: number) => heights[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))]!;
	const flat = Math.sin(ALTITUDE);
	const shade = new Uint8Array(heights.length);
	for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
		// The surface normal from central differences: east (x) and north (−y) gradients.
		const [east, north] = [(at(x + 1, y) - at(x - 1, y)) / (2 * metresPerPixel), (at(x, y - 1) - at(x, y + 1)) / (2 * metresPerPixel)];
		const length = Math.hypot(east, north, 1);
		const light = (Math.cos(ALTITUDE) * (-east * Math.sin(AZIMUTH) - north * Math.cos(AZIMUTH)) + flat) / length;
		shade[y * size + x] = Math.round(255 * Math.min(1, Math.max(0, (flat - light) / flat)));
	}
	return shade;
}

// A tile's (GRID + 1)² grid on the sphere as xyz offsets from its centre plus the texture coordinate, and its centre.
export function tileGrid(z: number, x: number, y: number): { center: Vec3; vertices: Float32Array } {
	const center = toSphere(...lonLatOf(z, x + 0.5, y + 0.5));
	const vertices: number[] = [];
	for (let v = 0; v <= GRID; v++) for (let u = 0; u <= GRID; u++) vertices.push(...toSphere(...lonLatOf(z, x + u / GRID, y + v / GRID)).map((value, axis) => value - center[axis]!), u / GRID, v / GRID);
	return { center, vertices: new Float32Array(vertices) };
}
