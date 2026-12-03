import { createServer, type Server } from 'node:http';
import { extname, resolve } from 'node:path';
import { clientAddress, proxy, trustedProxies } from './proxy.ts';
import { serveStatic } from './static.ts';
import { TILEJSON, type TileProxy } from './tile-proxy.ts';

const LANDING_ROOT = resolve(import.meta.dirname, '../../landing/dist');
const FRONT_ROOT = resolve(import.meta.dirname, '../../front/dist');
const SECURITY_HEADERS = {
	'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};

export function createBack(productName: string, api: URL, tiles: TileProxy, trusted = trustedProxies('')): Server {
	return createServer((req, res) => {
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
		const pathname = req.url!.split('?')[0]!;
		if (pathname === '/api' || pathname.startsWith('/api/')) {
			proxy(api, req, res, trusted);
			return;
		}
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405, { Allow: 'GET, HEAD' }).end();
			return;
		}
		// Map tiles come through back (tile-proxy.ts), so every page keeps connect-src 'self'.
		if (pathname === '/globe/tiles.json') {
			res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }).end(TILEJSON);
			return;
		}
		if (pathname.startsWith('/globe/tiles/') || pathname.startsWith('/globe/terrain/')) {
			// The one approved catch (Bendik): when an upstream cannot be reached, only this tile fails, with 502; back stays up.
			tiles(pathname, clientAddress(req, trusted) ?? '', res).catch(() => res.writeHead(502, { 'Cache-Control': 'no-store' }).end());
			return;
		}
		if (pathname === '/globe') {
			res.writeHead(302, { Location: '/app/globe' }).end();
			return;
		}
		if (pathname.startsWith('/app/')) {
			const page = pathname.slice('/app'.length);
			serveStatic(FRONT_ROOT, page === '/' ? '/index.html' : extname(page) === '' ? `${page}.html` : page, res, productName);
			return;
		}
		serveStatic(LANDING_ROOT, pathname === '/' ? '/index.html' : pathname, res, productName);
	});
}
