import type { FastifyReply, FastifyRequest } from 'fastify';
import { selectRows, type Db } from './db.ts';
import { bearerToken, hashToken } from './session.ts';

declare module 'fastify' {
	interface FastifyRequest {
		accountId: string;
		authTime: string;
		authKind: 'token' | 'key';
	}
}

const API_KEY = /^Bearer (ak_[\w-]{43})$/;

// preHandler for API routes: `Authorization: Bearer` with a live access token or an API key (told apart by the ak_ format), else 401.
export function requireAccount(db: Db) {
	return async (request: FastifyRequest, reply: FastifyReply) => {
		const key = API_KEY.exec(String(request.headers.authorization))?.[1];
		if (key !== undefined) {
			const [row] = await selectRows(db, 'SELECT account_id FROM api_keys WHERE key_hash = ?', [hashToken(key)]);
			if (row === undefined) return reply.code(401).send({ error: 'unauthorized' });
			request.accountId = String(row.account_id);
			request.authKind = 'key';
			return;
		}
		const token = bearerToken(request);
		const rows = token === undefined ? [] : await selectRows(db, 'SELECT account_id, auth_time FROM access_tokens WHERE token_hash = ? AND expires_at > NOW()', [hashToken(token)]);
		if (rows[0] === undefined) return reply.code(401).send({ error: 'unauthorized' });
		request.accountId = String(rows[0].account_id);
		request.authTime = String(rows[0].auth_time);
		request.authKind = 'token';
	};
}

// preHandler after requireAccount for what only the signed-in user may do (manage API keys, delete the account): API keys get 403.
export async function accessTokenOnly(request: FastifyRequest, reply: FastifyReply) {
	if (request.authKind !== 'token') return reply.code(403).send({ error: 'access_token_required' });
}
