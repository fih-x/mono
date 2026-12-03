import type { ServerResponse } from 'node:http';
import { ByteCache } from './byte-cache.ts';
import { stripTile } from './tiles.ts';

const ORIGIN = 'https://tiles.openfreemap.org';
// The two upstreams: OpenFreeMap vector tiles, whose URLs name the current planet build and whose bodies are stripped to the
// drawn layers, and Terrarium elevation PNGs (AWS open data), passed through unchanged.
const SOURCES = [
	{ path: /^\/globe\/tiles\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.pbf$/, type: 'application/x-protobuf', vector: true },
	{ path: /^\/globe\/terrain\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.png$/, type: 'image/png', vector: false },
];
const TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
// MISSES_PER_MINUTE: a cold zoom from space to street level asks for about 550 tiles a minute (GPU cold run), so 1500 leaves
// room for a real user and still caps what one client can make back fetch.
const [MAX_ZOOM, BUILD_TTL, MISSES_PER_MINUTE] = [14, 60 * 60 * 1000, 1500];
export const TILEJSON = JSON.stringify({ tilejson: '3.0.0', tiles: ['/globe/tiles/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: MAX_ZOOM });

type Tile = { status: 200 | 404 | 429 | 502; body: Uint8Array };
// Globe tiles from both sources, fetched by back so a provider never sees a user's address, cookies or map areas, and kept
// in one byte-capped cache. Requests to upstream carry nothing from the client and give up after
// `timeout` ms. Each client may cause MISSES_PER_MINUTE upstream fetches a minute (cache hits are free), so back cannot be
// used to hammer OpenFreeMap.
export type TileProxy = ReturnType<typeof createTileProxy>;
export function createTileProxy(budget: number, timeout: number) {
	const cache = new ByteCache<Tile>(budget);
	let build = { template: '', expires: 0 };
	let misses = { minute: 0, byClient: new Map<string, number>() };
	const failed: Tile = { status: 502, body: new Uint8Array() };
	async function load(url: string, vector: boolean): Promise<Tile> {
		const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
		const bytes = response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
		const tile = bytes !== null && vector ? stripTile(bytes) : bytes;
		return tile !== null ? { status: 200, body: tile } : response.status === 404 ? { status: 404, body: new Uint8Array() } : failed;
	}
	async function tile(vector: boolean, z: number, x: number, y: number, client: string): Promise<Tile> {
		if (vector && Date.now() >= build.expires) {
			const planet = await fetch(`${ORIGIN}/planet`, { signal: AbortSignal.timeout(timeout) });
			const template = planet.ok ? ((await planet.json()) as { tiles?: unknown[] }).tiles?.[0] : undefined;
			if (typeof template !== 'string' || !template.startsWith(`${ORIGIN}/`)) return failed;
			build = { template, expires: Date.now() + BUILD_TTL };
		}
		const url = (vector ? build.template : TERRAIN).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
		const cached = cache.get(url);
		if (cached !== undefined) return cached;
		const minute = Math.floor(Date.now() / 60_000);
		if (minute !== misses.minute) misses = { minute, byClient: new Map() };
		const count = (misses.byClient.get(client) ?? 0) + 1;
		misses.byClient.set(client, count);
		if (count > MISSES_PER_MINUTE) return { status: 429, body: new Uint8Array() };
		const loaded = await load(url, vector);
		if (loaded.status !== 502) cache.set(url, loaded);
		return loaded;
	}
	return async (pathname: string, client: string, res: ServerResponse) => {
		const source = SOURCES.find(({ path }) => path.test(pathname));
		const [z, x, y] = (source?.path.exec(pathname)?.slice(1) ?? []).map(Number);
		if (source === undefined || z === undefined || x === undefined || y === undefined || z > MAX_ZOOM || x >= 2 ** z || y >= 2 ** z) return void res.writeHead(400).end();
		const { status, body } = await tile(source.vector, z, x, y, client);
		res.writeHead(status, { 'Content-Type': source.type, 'Cache-Control': status === 200 || status === 404 ? 'public, max-age=86400' : 'no-store' }).end(body);
	};
}
