import { createServer, type Server } from 'node:http';
import { resolve } from 'node:path';
import { serveStatic } from './static.ts';

const LANDING_ROOT = resolve(import.meta.dirname, '../../landing');
const SECURITY_HEADERS = {
	'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};

export function createBack(productName: string): Server {
	return createServer((req, res) => {
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405, { Allow: 'GET, HEAD' }).end();
			return;
		}
		const pathname = req.url!.split('?')[0]!;
		serveStatic(LANDING_ROOT, pathname === '/' ? '/index.html' : pathname, res, productName);
	});
}
