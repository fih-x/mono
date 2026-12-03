import { request, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http';
import { BlockList, isIP } from 'node:net';
import { pipeline } from 'node:stream';

const BODY_LIMIT = 1024 * 1024;
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
const REQUEST_DROPPED = [...HOP_BY_HOP, 'host', 'forwarded', 'x-real-ip'];

// TRUST_PROXY: comma-separated CIDRs or addresses of the reverse proxies in front of back (none when back is the edge, as in dev).
export function trustedProxies(cidrs: string): BlockList {
	const list = new BlockList();
	for (const [address, prefix] of cidrs.split(',').filter(Boolean).map((cidr) => cidr.trim().split('/'))) {
		const type = isIP(address!) === 6 ? 'ipv6' : 'ipv4';
		list.addSubnet(address!, prefix === undefined ? (type === 'ipv6' ? 128 : 32) : Number(prefix), type);
	}
	return list;
}

// The client address api sees: what a trusted proxy last appended to X-Forwarded-For, otherwise the peer itself.
export function clientAddress(req: IncomingMessage, trusted: BlockList): string | undefined {
	const peer = req.socket.remoteAddress;
	const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim();
	const fromProxy = peer !== undefined && isIP(forwarded) !== 0 && trusted.check(peer, isIP(peer) === 6 ? 'ipv6' : 'ipv4');
	return fromProxy ? forwarded : peer;
}

export function proxy(api: URL, req: IncomingMessage, res: ServerResponse, trusted: BlockList): void {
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
		const headers: OutgoingHttpHeaders = { ...req.headers };
		for (const name of Object.keys(headers)) if (name.startsWith('x-forwarded-') || REQUEST_DROPPED.includes(name)) delete headers[name];
		const own = { 'content-length': String(body.length), 'x-forwarded-for': clientAddress(req, trusted), 'x-forwarded-host': req.headers.host };
		for (const [name, value] of Object.entries(own)) if (value !== undefined) headers[name] = value;
		const upstream = request(api, { method: req.method, path: req.url, headers }, (apiRes) => {
			const responseHeaders = { ...apiRes.headers };
			for (const name of HOP_BY_HOP) delete responseHeaders[name];
			res.writeHead(apiRes.statusCode!, responseHeaders);
			pipeline(apiRes, res, () => {});
		});
		// A client that leaves takes api's request with it: api sees its connection close and stops the work (a chat reply stops
		// Claude and Keenable, and settles its hold).
		res.on('close', () => upstream.destroy());
		upstream.on('error', () => res.writeHead(502).end());
		upstream.end(body);
	});
}
