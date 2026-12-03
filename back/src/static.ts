import { readFile } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
};

// Paths are not percent-decoded: encoded separators and dots stay literal file name characters.
export function serveStatic(root: string, pathname: string, res: ServerResponse): void {
	const file = resolve(root, '.' + pathname);
	const type = CONTENT_TYPES[extname(file)];
	if (!file.startsWith(root + sep) || type === undefined) {
		res.writeHead(404).end();
		return;
	}
	readFile(file, (error, data) => {
		if (error) res.writeHead(404).end();
		else res.writeHead(200, { 'Content-Type': type }).end(data);
	});
}
