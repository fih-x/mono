// Web Mercator tile math, the zoom for a camera altitude, and the streaming of tiles: an LRU of decoded tiles plus
// in-flight fetches that are aborted once their tile leaves the view.
export const MAX_ZOOM = 14;

export function tileKey(z: number, x: number, y: number): string {
	return `${z}/${x}/${y}`;
}

export function tileOf(lon: number, lat: number, z: number): [number, number] {
	const n = 2 ** z;
	const phi = (lat * Math.PI) / 180;
	const x = Math.floor(((lon + 180) / 360) * n);
	const y = Math.floor(((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n);
	return [Math.min(n - 1, Math.max(0, x)), Math.min(n - 1, Math.max(0, y))];
}

// Longitude and latitude of a (fractional) tile coordinate: x and y may carry the position inside the tile.
export function lonLatOf(z: number, x: number, y: number): [number, number] {
	const n = 2 ** z;
	return [(x / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI];
}

// Roughly four tiles across the view: a tile spans 2π/2^z radians and the view about altitude/2 (altitude in earth radii).
export function zoomFor(altitude: number): number {
	return Math.max(0, Math.min(MAX_ZOOM, Math.round(Math.log2((4 * Math.PI) / altitude))));
}

export class TileCache<T> {
	readonly entries = new Map<string, T>();
	readonly capacity: number;
	readonly onEvict: (value: T) => void;

	constructor(capacity: number, onEvict: (value: T) => void) {
		this.capacity = capacity;
		this.onEvict = onEvict;
	}

	get(key: string): T | undefined {
		const value = this.entries.get(key);
		if (value !== undefined) this.entries.delete(key);
		if (value !== undefined) this.entries.set(key, value);
		return value;
	}

	set(key: string, value: T): void {
		this.entries.set(key, value);
		for (const [oldest, evicted] of this.entries) {
			if (this.entries.size <= this.capacity) break;
			this.entries.delete(oldest);
			this.onEvict(evicted);
		}
	}
}

// A tile whose fetch failed waits this long before it is asked for again; a tile that merely left the view does not wait.
export const RETRY_MS = 10_000;

// The one place a tile fetch may fail, shared by every tile layer: fetches `url` and hands the response to `use`. A failed
// fetch, a bad status or a failing `use` ends the tile's wait and holds it back for RETRY_MS in `failed`; an aborted load
// leaves no trace, since a newer load may own its key by then.
export function fetchTile(url: Promise<string>, key: string, signal: AbortSignal, priority: RequestPriority, pending: Map<string, AbortController>, failed: Map<string, number>, use: (response: Response) => Promise<void>): void {
	url
		.then((href) => fetch(href, { signal, priority }))
		.then(async (response) => {
			if (!response.ok) throw new Error(`tile ${key}: ${response.status}`);
			await use(response);
		})
		.then(
			() => signal.aborted || (pending.delete(key), failed.delete(key)),
			() => signal.aborted || (pending.delete(key), failed.set(key, Date.now() + RETRY_MS)),
		);
}

// Starts a load for every wanted tile that is neither cached nor in flight, and aborts in-flight tiles no longer wanted.
export function stream<T>(wanted: Set<string>, cache: TileCache<T>, pending: Map<string, AbortController>, load: (key: string, signal: AbortSignal) => void): void {
	for (const [key, controller] of pending) if (!wanted.has(key)) {
		controller.abort();
		pending.delete(key);
	}
	for (const key of wanted) if (!cache.entries.has(key) && !pending.has(key)) {
		const controller = new AbortController();
		pending.set(key, controller);
		load(key, controller.signal);
	}
}

const parentOf = (key: string): string => {
	const [z, x, y] = key.split('/').map(Number) as [number, number, number];
	return tileKey(z - 1, x >> 1, y >> 1);
};
const childrenOf = (key: string): string[] => {
	const [z, x, y] = key.split('/').map(Number) as [number, number, number];
	return [0, 1, 2, 3].map((k) => tileKey(z + 1, 2 * x + (k & 1), 2 * y + (k >> 1)));
};

// The tiles to stream: the visible ones, the whole-world tile as the last fallback, and those ancestors of visible tiles
// that are already loading, since they stand in until the visible tiles arrive.
export function streamed(visible: Set<string>, pending: Map<string, AbortController>): Set<string> {
	const keep = new Set([...visible, tileKey(0, 0, 0)]);
	for (let key of visible) while (!key.startsWith('0/')) if (pending.has((key = parentOf(key)))) keep.add(key);
	return keep;
}

// How long a new level of detail fades in while its stand-in fades out.
export const FADE_MS = 250;

// What to draw for the visible tiles, and at which opacity, so the globe never goes blank while a new level of detail
// loads, in either direction. A visible tile shows once all its visible siblings are ready; until then the nearest loaded
// ancestor stands in (zooming in). A visible tile that is not loaded yet shows its loaded children instead (zooming out).
// Over FADE_MS from its group's readiness a tile fades in while its stand-in fades out. Where an opaque stand-in ancestor
// also covers loaded tiles, only the ancestor is drawn, so two levels of detail never overlap outside a fade. A tile already
// `shown` in full stays in full while it is in view, also over a stand-in that a sibling just come into view still needs.
export function drawable(visible: Set<string>, readyAt: (key: string) => number | undefined, now: number, shown: (key: string) => boolean): Map<string, number> {
	const draw = new Map<string, number>();
	const show = (key: string, opacity: number) => opacity > 0 && draw.set(key, Math.max(opacity, draw.get(key) ?? 0));
	const loaded = (key: string) => readyAt(key) !== undefined;
	const kept = (key: string) => shown(key) && loaded(key);
	for (const key of visible) {
		const siblings = key.startsWith('0/') ? [key] : childrenOf(parentOf(key)).filter((sibling) => visible.has(sibling));
		const fade = kept(key) ? 1 : siblings.every(loaded) ? Math.min(1, (now - Math.max(...siblings.map((sibling) => readyAt(sibling)!))) / FADE_MS) : 0;
		show(key, fade);
		const children = childrenOf(key).filter(loaded);
		let ancestor = key.startsWith('0/') ? key : parentOf(key);
		while (!ancestor.startsWith('0/') && !loaded(ancestor)) ancestor = parentOf(ancestor);
		if (children.length > 0 && fade < 1) children.forEach((child) => show(child, 1 - fade));
		else if (ancestor !== key && loaded(ancestor)) show(ancestor, 1 - fade);
		else if (loaded(key)) show(key, 1);
	}
	const covered = (key: string): boolean => !key.startsWith('0/') && (draw.get(parentOf(key)) === 1 || covered(parentOf(key)));
	return new Map([...draw].filter(([key]) => kept(key) || !covered(key)));
}
