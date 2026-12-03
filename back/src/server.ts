import { createServer, type Server } from 'node:http';
import { extname, resolve } from 'node:path';
import { proxy } from './proxy.ts';
import { serveStatic } from './static.ts';

const LANDING_ROOT = resolve(import.meta.dirname, '../../landing/dist');
const FRONT_ROOT = resolve(import.meta.dirname, '../../front/dist');
const SECURITY_HEADERS = {
	'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};

export function createBack(productName: string, api: URL): Server {
	return createServer((req, res) => {
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
		const pathname = req.url!.split('?')[0]!;
		if (pathname === '/api' || pathname.startsWith('/api/')) {
			proxy(api, req, res);
			return;
		}
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405, { Allow: 'GET, HEAD' }).end();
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
