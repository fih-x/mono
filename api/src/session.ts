import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { selectRows, type Db } from './db.ts';

export const SESSION_COOKIE = '__Host-mono_session';
const SESSION_MINUTES = { full: 7 * 24 * 60, enroll: 10 };
export const COOKIE_OPTIONS = { path: '/', httpOnly: true, secure: true, sameSite: 'lax' } as const;

export function hashToken(token: string) {
	return createHash('sha256').update(token).digest('hex');
}

// A 'full' session comes only from a passkey sign-in; an 'enroll' session (from Google/GitHub) may only register one passkey.
export async function startSession(db: Db, reply: FastifyReply, accountId: string, scope: 'full' | 'enroll') {
	const token = randomBytes(32).toString('base64url');
	const outcome = await db([{
		sql: `INSERT INTO sessions (token_hash, account_id, scope, created_at, expires_at) VALUES (?, ?, ?, NOW(), NOW() + INTERVAL ${SESSION_MINUTES[scope]} MINUTE)`,
		params: [hashToken(token), accountId, scope],
	}]);
	if (!outcome.ok) throw new Error(`session insert rejected: ${outcome.code}`);
	reply.setCookie(SESSION_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: SESSION_MINUTES[scope] * 60 });
}

// The live login session of the request's cookie, if any.
export async function readSession(db: Db, request: FastifyRequest) {
	const token = request.cookies[SESSION_COOKIE];
	const rows = token === undefined ? [] : await selectRows(db, 'SELECT account_id, created_at, scope FROM sessions WHERE token_hash = ? AND expires_at > NOW()', [hashToken(token)]);
	return token === undefined || rows[0] === undefined ? null : { tokenHash: hashToken(token), accountId: String(rows[0].account_id), createdAt: String(rows[0].created_at), scope: String(rows[0].scope) };
}

// The access token in `Authorization: Bearer`, if well-formed.
export function bearerToken(request: FastifyRequest) {
	return /^Bearer ([\w-]{43})$/.exec(String(request.headers.authorization))?.[1];
}

// CSRF guard for cookie-authenticated mutations: browsers always send Origin on cross-site POSTs.
export function sameOrigin(publicOrigin: string) {
	return async (request: FastifyRequest, reply: FastifyReply) => {
		if (request.headers.origin !== publicOrigin) return reply.code(403).send({ error: 'forbidden_origin' });
	};
}

export function sessionRoutes(app: FastifyInstance, publicOrigin: string, db: Db) {
	app.post('/api/auth/sign-out', { preHandler: sameOrigin(publicOrigin) }, async (request, reply) => {
		const token = request.cookies[SESSION_COOKIE];
		if (token !== undefined) await db([{ sql: 'DELETE FROM sessions WHERE token_hash = ?', params: [hashToken(token)] }]);
		const bearer = bearerToken(request);
		if (bearer !== undefined) await db([{ sql: 'DELETE FROM access_tokens WHERE token_hash = ?', params: [hashToken(bearer)] }]);
		return reply.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS).code(204).send();
	});
}
