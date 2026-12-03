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
