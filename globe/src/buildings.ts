import { toSphere, type Vec3 } from './geometry.ts';
import type { Layer } from './mvt.ts';
import { lonLatOf } from './tiles.ts';

const EARTH_RADIUS_M = 6_371_008.8;
// A wall corner gets a vertical edge only where the outline turns by more than about 15°, so curved walls stay clean.
const CORNER_SINE = 0.26;

// Ear clipping of one closed ring (flat x, y pairs, the last point repeating the first): triangles as index triples into
// the ring's points, covering it whatever its winding. Collinear and repeated points are dropped without a triangle; a
// self-touching ring stops where no ear is left. Building footprints are small, so the quadratic search is cheap.
export function triangulate(ring: number[]): number[] {
	const cross = (a: number, b: number, c: number) => (ring[2 * b]! - ring[2 * a]!) * (ring[2 * c + 1]! - ring[2 * a + 1]!) - (ring[2 * b + 1]! - ring[2 * a + 1]!) * (ring[2 * c]! - ring[2 * a]!);
	const left = Array.from({ length: ring.length / 2 - 1 }, (_, k) => k);
	const sign = Math.sign(left.reduce((area, k) => area + cross(0, k, (k + 1) % left.length), 0));
	const inside = (p: number, a: number, b: number, c: number) => sign * cross(a, b, p) >= 0 && sign * cross(b, c, p) >= 0 && sign * cross(c, a, p) >= 0;
	const triangles: number[] = [];
	while (left.length >= 3) {
		const corner = (k: number) => [left[(k + left.length - 1) % left.length]!, left[k]!, left[(k + 1) % left.length]!] as const;
		const ear = left.findIndex((_, k) => {
			const [a, b, c] = corner(k);
			const turn = sign * cross(a, b, c);
			return turn === 0 || (turn > 0 && left.every((p) => p === a || p === b || p === c || !inside(p, a, b, c)));
		});
		if (ear < 0) break;
		if (sign * cross(...corner(ear)) > 0) triangles.push(...corner(ear));
		left.splice(ear, 1);
	}
	return triangles;
}

// One tile's buildings extruded from render_min_height to render_height (metres) and placed relative to the tile centre:
// white faces (walls and roofs, as a triangle list of xyz) and edges in the line segment format (a, b, style) for the ground
// and roof outlines and the wall corners. Outline edges along the tile clip are no real walls and are left out; courtyards
// are roofed over.
export function buildingMeshes(z: number, x: number, y: number, layer: Layer, center: Vec3, style: number): { faces: Float32Array; edges: Float32Array } {
	const [faces, edges]: [number[], number[]] = [[], []];
	for (const feature of layer.features) {
		const [top, bottom] = [Number(feature.properties['render_height'] ?? 0), Number(feature.properties['render_min_height'] ?? 0)];
		if (feature.properties['hide_3d'] === 1) continue;
		for (const ring of feature.lines) {
			const point = (k: number, height: number) => toSphere(...lonLatOf(z, x + ring[2 * k]! / layer.extent, y + ring[2 * k + 1]! / layer.extent)).map((value, axis) => value * (1 + height / EARTH_RADIUS_M) - center[axis]!);
			const outside = (a: number, b: number) => (a <= 0 && b <= 0) || (a >= layer.extent && b >= layer.extent);
			const count = ring.length / 2 - 1;
			for (let k = 0; k < count; k++) {
				const previous = (k + count - 1) % count;
				const [x0, y0, x1, y1, x2, y2] = [previous, previous, k, k, k + 1, k + 1].map((index, axis) => ring[2 * index + (axis % 2)]!) as [number, number, number, number, number, number];
				if (outside(x1, x2) || outside(y1, y2)) continue;
				const [low, next, high, nextHigh] = [point(k, bottom), point(k + 1, bottom), point(k, top), point(k + 1, top)];
				edges.push(...low, ...next, style);
				if (top <= bottom) continue;
				faces.push(...low, ...next, ...nextHigh, ...low, ...nextHigh, ...high);
				edges.push(...high, ...nextHigh, style);
				const turn = (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1);
				if (Math.abs(turn) > CORNER_SINE * Math.hypot(x1 - x0, y1 - y0) * Math.hypot(x2 - x1, y2 - y1)) edges.push(...low, ...high, style);
			}
			if (top > bottom) for (const index of triangulate(ring)) faces.push(...point(index, top));
		}
	}
	return { faces: new Float32Array(faces), edges: new Float32Array(edges) };
}
