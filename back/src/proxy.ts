import { request, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream';

const BODY_LIMIT = 1024 * 1024;
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];

export function proxy(api: URL, req: IncomingMessage, res: ServerResponse): void {
	const chunks: Buffer[] = [];
	let size = 0;
	req.on('data', (chunk: Buffer) => {
		size += chunk.length;
		chunks.push(chunk);
		if (size > BODY_LIMIT) {
			req.removeAllListeners('data').removeAllListeners('end');
			res.writeHead(413, { Connection: 'close' }).end();
		}
	});
	req.on('end', () => {
		const body = Buffer.concat(chunks);
		const headers: OutgoingHttpHeaders = { ...req.headers, 'content-length': String(body.length), 'x-forwarded-for': req.socket.remoteAddress, 'x-forwarded-host': req.headers.host };
		for (const name of [...HOP_BY_HOP, 'host', 'x-forwarded-proto']) delete headers[name];
		const upstream = request(api, { method: req.method, path: req.url, headers }, (apiRes) => {
			const responseHeaders = { ...apiRes.headers };
			for (const name of HOP_BY_HOP) delete responseHeaders[name];
			res.writeHead(apiRes.statusCode!, responseHeaders);
			pipeline(apiRes, res, () => {});
		});
		upstream.on('error', () => res.writeHead(502).end());
		upstream.end(body);
	});
}
