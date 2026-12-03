// Land of a 64×32 equirectangular map: north at the top, longitude -180° to 180° from left to right.
const LAND = [
	'................................................................',
	'..............######.#######.......#............##..............',
	'...........########.########..............#.....####............',
	'...####..##########...######.......#############################',
	'...##################..##...##...###############################',
	'....###########...###..........#.###########################....',
	'.........#######..####.........#.########################...#...',
	'..........############.........######..###################......',
	'..........##########..........#####..###.##############.........',
	'...........#######.............###...################..##.......',
	'............###..#............########################..........',
	'............###..............#########.###..####.####...........',
	'.............###.##..........#############...##..##.............',
	'................#............##########.#........##..#..........',
	'..................###.........###########.....#.................',
	'..................#####...........#####..........#####..........',
	'..................########........#####...........###..####.....',
	'..................########........#####............#.....##.....',
	'..................#######.........#####.#..............##.......',
	'....................#####.........####..#............#####......',
	'....................###............###..#...........#######.....',
	'...................####............##...............###.###.....',
	'...................###.............#.....................##....#',
	'...................##.........................................#.',
	'...................#............................................',
	'...................#............................................',
	'................................................................',
	'....................##..........................................',
	'.....################.......####################################',
	'....#################.....######################################',
	'################################################################',
	'################################################################',
];
const FRAMES = 120;
const ROWS = 21;
const COLS = 35;
// On a white page the ink is the shadow: each ramp runs from the lit glyph to the shaded one, and every land glyph carries
// more ink than any sea glyph, so land stays darker than sea on both sides of the terminator.
const LAND_SHADES = '=+*#%@';
const SEA_SHADES = '.:';
// Cells beyond this radius stay blank: the outermost ring would only hold lone glyphs at the poles.
const RADIUS = 0.97;
const LIGHT = [-0.4, 0.3, 0.85].map((value) => value / Math.hypot(-0.4, 0.3, 0.85));

// The glyph for a land or sea cell lit with `light` (0 shaded, 1 facing the light).
export function shade(land: boolean, light: number): string {
	const shades = land ? LAND_SHADES : SEA_SHADES;
	return shades[Math.round((1 - light) * (shades.length - 1))]!;
}

// One frame per 360°/FRAMES of rotation, the surface moving east as seen from space: orthographic, lit from the upper left. Frame FRAMES would equal frame 0, so the sequence loops.
export function globeFrames(): string[] {
	return Array.from({ length: FRAMES }, (_, frame) =>
		Array.from({ length: ROWS }, (_, row) =>
			Array.from({ length: COLS }, (_, col) => {
				const x = (2 * col) / (COLS - 1) - 1;
				const y = 1 - (2 * row) / (ROWS - 1);
				if (x * x + y * y > RADIUS ** 2) return ' ';
				const z = Math.sqrt(1 - x * x - y * y);
				const longitude = Math.atan2(x, z) - (2 * Math.PI * frame) / FRAMES;
				const mapRow = Math.min(LAND.length - 1, Math.floor((0.5 - Math.asin(y) / Math.PI) * LAND.length));
				const mapCol = Math.floor((((longitude / (2 * Math.PI) + 0.5) % 1) + 1) % 1 * LAND[0]!.length);
				return shade(LAND[mapRow]![mapCol] === '#', Math.max(0, x * LIGHT[0]! + y * LIGHT[1]! + z * LIGHT[2]!));
			}).join(''),
		).join('\n'),
	);
}
