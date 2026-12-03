import type { ServerResponse } from 'node:http';
import { ByteCache } from './byte-cache.ts';
import { stripTile } from './tiles.ts';

const ORIGIN = 'https://tiles.openfreemap.org';
const TILE_PATH = /^\/globe\/tiles\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.pbf$/;
const [MAX_ZOOM, BUILD_TTL] = [14, 60 * 60 * 1000];
export const TILEJSON = JSON.stringify({ tilejson: '3.0.0', tiles: ['/globe/tiles/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: MAX_ZOOM });

type Tile = { status: 200 | 404 | 502; body: Uint8Array };
// Globe tiles from OpenFreeMap, fetched by back so the provider never sees a user's address, cookies or map areas; stripped
// to the drawn layers and kept in a byte-capped cache. Requests to upstream carry nothing from the client and give up after
// `timeout` ms.
export type TileProxy = ReturnType<typeof createTileProxy>;
export function createTileProxy(budget: number, timeout: number) {
	const cache = new ByteCache<Tile>(budget);
	let build = { template: '', expires: 0 };
	const failed: Tile = { status: 502, body: new Uint8Array() };
	async function load(url: string): Promise<Tile> {
		const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
		const tile = response.ok ? stripTile(new Uint8Array(await response.arrayBuffer())) : null;
		return tile !== null ? { status: 200, body: tile } : response.status === 404 ? { status: 404, body: new Uint8Array() } : failed;
	}
	async function tile(z: number, x: number, y: number): Promise<Tile> {
		if (Date.now() >= build.expires) {
			const planet = await fetch(`${ORIGIN}/planet`, { signal: AbortSignal.timeout(timeout) });
			const template = planet.ok ? ((await planet.json()) as { tiles?: unknown[] }).tiles?.[0] : undefined;
			if (typeof template !== 'string' || !template.startsWith(`${ORIGIN}/`)) return failed;
			build = { template, expires: Date.now() + BUILD_TTL };
		}
		const url = build.template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
		const cached = cache.get(url);
		if (cached !== undefined) return cached;
		const loaded = await load(url);
		if (loaded.status !== 502) cache.set(url, loaded);
		return loaded;
	}
	return async (pathname: string, res: ServerResponse) => {
		const [z, x, y] = (TILE_PATH.exec(pathname)?.slice(1) ?? []).map(Number);
		if (z === undefined || x === undefined || y === undefined || z > MAX_ZOOM || x >= 2 ** z || y >= 2 ** z) return void res.writeHead(400).end();
		const { status, body } = await tile(z, x, y);
		res.writeHead(status, { 'Content-Type': 'application/x-protobuf', 'Cache-Control': status === 200 || status === 404 ? 'public, max-age=86400' : 'no-store' }).end(body);
	};
}
