// What the chat's heatmaps look like on the globe: a value grid (rows north to south, values 0..1) as RGBA pixels on the
// blue → yellow → red ramp, transparent where the value is low so the map shows through.
export function heatmapPixels(grid: number[][]): { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> } {
	const [height, width] = [grid.length, Math.max(0, ...grid.map((row) => row.length))];
	const data = new Uint8ClampedArray(width * height * 4);
	grid.forEach((row, y) => row.forEach((raw, x) => {
		const value = Math.max(0, Math.min(1, Number(raw) || 0));
		const [low, high] = [Math.min(1, value * 2), Math.max(0, value * 2 - 1)];
		const rgb = [0.1 + 0.9 * low, 0.2 + 0.7 * low - 0.8 * high, 1 - 0.9 * low - 0.05 * high];
		data.set([...rgb.map((channel) => Math.round(255 * channel)), value < 0.02 ? 0 : Math.round(255 * (0.15 + 0.55 * value))], (y * width + x) * 4);
	}));
	return { width, height, data };
}

// Made-up heatmaps for the agent to show until real data is connected: each a few Gaussian bumps (centre u, v across the
// bounds from the north-west, spread, weight) on a 64 × 64 grid.
const BUMPS: Record<string, number[][]> = {
	population: [[0.35, 0.4, 0.14, 1], [0.7, 0.65, 0.1, 0.7], [0.55, 0.15, 0.06, 0.4]],
	footfall: [[0.5, 0.5, 0.05, 1], [0.3, 0.6, 0.04, 0.8], [0.65, 0.35, 0.05, 0.7], [0.45, 0.8, 0.03, 0.5]],
	rent: [[0.5, 0.45, 0.22, 0.9], [0.25, 0.25, 0.08, 0.5]],
	noise: [[0.2, 0.5, 0.03, 1], [0.4, 0.5, 0.03, 1], [0.6, 0.5, 0.03, 1], [0.8, 0.5, 0.03, 1], [0.5, 0.2, 0.12, 0.4]],
};
export const DEMO_HEATMAPS: Record<string, number[][]> = Object.fromEntries(Object.entries(BUMPS).map(([name, bumps]) => [name, Array.from({ length: 64 }, (_, y) => Array.from({ length: 64 }, (_, x) => Math.min(1, bumps.reduce((sum, [u, v, spread, weight]) => sum + weight! * Math.exp(-((x / 63 - u!) ** 2 + (y / 63 - v!) ** 2) / (2 * spread! ** 2)), 0))))]));
