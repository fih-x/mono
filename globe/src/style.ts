// Dark line art: per style index the colour (linear RGBA) and the width in pixels.
export const STYLES = [[0.3, 0.6, 1, 1, 1.2], [0.92, 0.92, 0.92, 1, 1.2], [0.6, 0.6, 0.65, 0.8, 0.8], [0.85, 0.65, 0.35, 1, 1], [0.55, 0.58, 0.65, 0.8, 0.6], [0.45, 0.47, 0.52, 0.7, 0.5]];
const MAJOR_ROADS = ['motorway', 'trunk', 'primary'];

// Water outlines (coasts, lakes), country and region borders, major and other roads, buildings; everything else is left out.
export function styleOf(layer: string, properties: Record<string, string | number>): number | undefined {
	const admin = Number(properties['admin_level']);
	if (layer === 'water') return 0;
	if (layer === 'boundary') return admin <= 2 ? 1 : admin <= 4 ? 2 : undefined;
	if (layer === 'transportation') return MAJOR_ROADS.includes(String(properties['class'])) ? 3 : 4;
	return layer === 'building' ? 5 : undefined;
}
