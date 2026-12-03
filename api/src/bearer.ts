import type { FastifyReply, FastifyRequest } from 'fastify';
import { selectRows, type Db } from './db.ts';
import { hashToken } from './session.ts';

declare module 'fastify' {
	interface FastifyRequest {
		accountId: string;
		authTime: string;
	}
}

// preHandler for API routes: requires a live access token in `Authorization: Bearer`, else 401.
export function requireAccount(db: Db) {
	return async (request: FastifyRequest, reply: FastifyReply) => {
		const token = /^Bearer ([\w-]{43})$/.exec(String(request.headers.authorization))?.[1];
		const rows = token === undefined ? [] : await selectRows(db, 'SELECT account_id, auth_time FROM access_tokens WHERE token_hash = ? AND expires_at > NOW()', [hashToken(token)]);
		if (rows[0] === undefined) return reply.code(401).send({ error: 'unauthorized' });
		request.accountId = String(rows[0].account_id);
		request.authTime = String(rows[0].auth_time);
	};
}
