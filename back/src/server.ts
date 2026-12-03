import { createServer, type Server } from 'node:http';
import { extname, resolve } from 'node:path';
import { proxy, trustedProxies } from './proxy.ts';
import { serveStatic } from './static.ts';

const LANDING_ROOT = resolve(import.meta.dirname, '../../landing/dist');
const FRONT_ROOT = resolve(import.meta.dirname, '../../front/dist');
const SECURITY_HEADERS = {
	'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};
// Only the globe document may fetch map tiles from OpenFreeMap; every other page keeps the strict policy.
const GLOBE_CSP = SECURITY_HEADERS['Content-Security-Policy'].replace("connect-src 'self'", "connect-src 'self' https://tiles.openfreemap.org");

export function createBack(productName: string, api: URL, trusted = trustedProxies('')): Server {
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
		if (pathname === '/globe') {
			res.writeHead(302, { Location: '/app/globe' }).end();
			return;
		}
		if (pathname.startsWith('/app/')) {
			if (pathname === '/app/globe') res.setHeader('Content-Security-Policy', GLOBE_CSP);
			const page = pathname.slice('/app'.length);
			serveStatic(FRONT_ROOT, page === '/' ? '/index.html' : extname(page) === '' ? `${page}.html` : page, res, productName);
			return;
		}
		serveStatic(LANDING_ROOT, pathname === '/' ? '/index.html' : pathname, res, productName);
	});
}
