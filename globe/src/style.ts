// Line art on white: blue water outlines, black land lines (lighter and thinner the finer the feature); per style index
// the colour (RGBA), the width in pixels and, optionally, the distance in camera heights beyond which the lines fade out.
export const STYLES = [[0.1, 0.35, 0.85, 1, 1.2], [0, 0, 0, 1, 1.2], [0, 0, 0, 0.55, 0.8], [0, 0, 0, 0.9, 1], [0, 0, 0, 0.6, 0.6], [0, 0, 0, 0.85, 0.6, 2]];
// Building edges: thin, nearly black outlines on white faces, fading out in the distance where they would merge into black.
export const BUILDING_STYLE = 5;
const MAJOR_ROADS = ['motorway', 'trunk', 'primary'];
// Paths, tracks, ferries and service roads cover fields and lakes with noise rather than line art.
const QUIET_ROADS = ['path', 'track', 'ferry', 'service'];

// Water outlines (coasts, lakes), country and region borders, major and other roads; buildings are extruded on their own
// (buildingMeshes), everything else is left out.
export function styleOf(layer: string, properties: Record<string, string | number>): number | undefined {
	const admin = Number(properties['admin_level']);
	if (layer === 'water') return 0;
	// Maritime boundaries run offshore along every coast and would double each coastline.
	if (layer === 'boundary') return properties['maritime'] === 1 ? undefined : admin <= 2 ? 1 : admin <= 4 ? 2 : undefined;
	if (layer === 'transportation') return QUIET_ROADS.includes(String(properties['class'])) ? undefined : MAJOR_ROADS.includes(String(properties['class'])) ? 3 : 4;
	return undefined;
}
