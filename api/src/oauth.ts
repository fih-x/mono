import rateLimit from '@fastify/rate-limit';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Db } from './db.ts';
import { hashToken, readSession } from './session.ts';

// The only client: our own front, a public client using PKCE.
const CLIENT_ID = 'front';
const CODE_SECONDS = 60;
const TOKEN_SECONDS = 60 * 60;
const PARAM = { type: 'string', maxLength: 512 };
export const AUTHORIZE_QUERY = {
	type: 'object',
	properties: { response_type: PARAM, client_id: PARAM, redirect_uri: PARAM, code_challenge: PARAM, code_challenge_method: PARAM, state: { ...PARAM, minLength: 1 }, prompt: PARAM },
};

const TOKEN_BODY = {
	type: 'object',
	properties: {
		grant_type: { const: 'authorization_code' },
		code: { type: 'string', pattern: '^[\\w-]{43}$' },
		redirect_uri: PARAM,
		client_id: PARAM,
		code_verifier: { type: 'string', pattern: '^[\\w.~-]{43,128}$' },
	},
	required: ['grant_type', 'code', 'redirect_uri', 'client_id', 'code_verifier'],
};

type AuthorizeQuery = Partial<Record<'response_type' | 'client_id' | 'redirect_uri' | 'code_challenge' | 'code_challenge_method' | 'state' | 'prompt', string>>;

export function oauthRoutes(app: FastifyInstance, publicOrigin: string, db: Db) {
	// The front's exact redirect URIs: the app's callback page, the region page, which keeps its own document and token,
	// and the globe, which mints its own token.
	const redirectUris = [`${publicOrigin}/app/callback`, `${publicOrigin}/app/region`, `${publicOrigin}/app/globe`];

	app.get<{ Querystring: AuthorizeQuery }>('/api/oauth/authorize', { schema: { querystring: AUTHORIZE_QUERY } }, async (request, reply) => {
		reply.header('cache-control', 'no-store');
		const { prompt, ...query } = request.query;
		// Never redirect to an unregistered client or URI.
		if (query.client_id !== CLIENT_ID || !redirectUris.includes(String(query.redirect_uri))) return reply.code(400).send({ error: 'invalid_client' });
		const back = (params: Record<string, string>) => reply.redirect(`${query.redirect_uri}?${new URLSearchParams({ ...params, ...(query.state === undefined ? {} : { state: query.state }) })}`);
		if (query.response_type !== 'code' || query.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(String(query.code_challenge)) || query.state === undefined) return back({ error: 'invalid_request' });
		const session = await readSession(db, request);
		if (session === null || prompt === 'login') return reply.redirect(`/app/sign-in?${new URLSearchParams(query)}`);
		const code = randomBytes(32).toString('base64url');
		const outcome = await db([{
			sql: `INSERT INTO oauth_codes (code_hash, account_id, redirect_uri, code_challenge, auth_time, expires_at) VALUES (?, ?, ?, ?, ?, NOW() + INTERVAL ${CODE_SECONDS} SECOND)`,
			params: [hashToken(code), session.accountId, String(query.redirect_uri), String(query.code_challenge), session.createdAt],
		}]);
		if (!outcome.ok) throw new Error(`code insert rejected: ${outcome.code}`);
		return back({ code });
	});

	app.register(async (scope) => {
		await scope.register(rateLimit, { global: false });
		scope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));
		scope.post<{ Body: Record<'code' | 'redirect_uri' | 'client_id' | 'code_verifier', string> }>('/api/oauth/token', { schema: { body: TOKEN_BODY }, attachValidation: true, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
			reply.header('cache-control', 'no-store');
			if (request.validationError !== undefined) return reply.code(400).send({ error: 'invalid_request' });
			const { code, redirect_uri, client_id, code_verifier } = request.body;
			if (client_id !== CLIENT_ID || !redirectUris.includes(redirect_uri)) return reply.code(400).send({ error: 'invalid_grant' });
			const codeHash = hashToken(code);
			const token = randomBytes(32).toString('base64url');
			// One transaction: lock the code; if it was already used it was replayed and may have leaked, so revoke what it issued;
			// issue a token only for a live, unused code matching the verifier and the redirect_uri it was issued for; then mark the code used.
			const outcome = await db([
				{ sql: 'SELECT code_hash FROM oauth_codes WHERE code_hash = ? FOR UPDATE', params: [codeHash] },
				{ sql: 'DELETE FROM access_tokens WHERE code_hash = ? AND EXISTS (SELECT 1 FROM oauth_codes WHERE code_hash = ? AND used_at IS NOT NULL)', params: [codeHash, codeHash] },
				{
					sql: `INSERT INTO access_tokens (token_hash, account_id, code_hash, auth_time, expires_at) SELECT ?, account_id, code_hash, auth_time, NOW() + INTERVAL ${TOKEN_SECONDS} SECOND FROM oauth_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > NOW() AND code_challenge = ? AND redirect_uri = ?`,
					params: [hashToken(token), codeHash, createHash('sha256').update(code_verifier).digest('base64url'), redirect_uri],
				},
				{ sql: 'UPDATE oauth_codes SET used_at = NOW() WHERE code_hash = ? AND used_at IS NULL', params: [codeHash] },
			]);
			if (!outcome.ok) throw new Error(`token exchange rejected: ${outcome.code}`);
			if (outcome.results[2]?.affectedRows !== 1) return reply.code(400).send({ error: 'invalid_grant' });
			return { access_token: token, token_type: 'Bearer', expires_in: TOKEN_SECONDS };
		});
	});
}
