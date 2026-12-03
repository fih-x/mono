import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Db } from './db.ts';
import { hashToken, readSession } from './session.ts';

// The only client: mono's own front, a public client using PKCE.
const CLIENT_ID = 'mono-front';
const CODE_SECONDS = 60;
const PARAM = { type: 'string', maxLength: 512 };
const AUTHORIZE_QUERY = {
	type: 'object',
	properties: { response_type: PARAM, client_id: PARAM, redirect_uri: PARAM, code_challenge: PARAM, code_challenge_method: PARAM, state: PARAM, prompt: PARAM },
};

type AuthorizeQuery = Partial<Record<'response_type' | 'client_id' | 'redirect_uri' | 'code_challenge' | 'code_challenge_method' | 'state' | 'prompt', string>>;

export function oauthRoutes(app: FastifyInstance, publicOrigin: string, db: Db) {
	const redirectUri = `${publicOrigin}/app/callback`;

	app.get<{ Querystring: AuthorizeQuery }>('/api/oauth/authorize', { schema: { querystring: AUTHORIZE_QUERY } }, async (request, reply) => {
		const { prompt, ...query } = request.query;
		// Never redirect to an unregistered client or URI.
		if (query.client_id !== CLIENT_ID || query.redirect_uri !== redirectUri) return reply.code(400).send({ error: 'invalid_client' });
		const back = (params: Record<string, string>) => reply.redirect(`${redirectUri}?${new URLSearchParams({ ...params, ...(query.state === undefined ? {} : { state: query.state }) })}`);
		if (query.response_type !== 'code' || query.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(String(query.code_challenge)) || query.state === undefined) return back({ error: 'invalid_request' });
		const session = await readSession(db, request);
		if (session === null || prompt === 'login') return reply.redirect(`/app/sign-in?${new URLSearchParams(query)}`);
		const code = randomBytes(32).toString('base64url');
		const outcome = await db([{
			sql: `INSERT INTO oauth_codes (code_hash, account_id, redirect_uri, code_challenge, auth_time, expires_at) VALUES (?, ?, ?, ?, ?, NOW() + INTERVAL ${CODE_SECONDS} SECOND)`,
			params: [hashToken(code), session.accountId, redirectUri, String(query.code_challenge), session.createdAt],
		}]);
		if (!outcome.ok) throw new Error(`code insert rejected: ${outcome.code}`);
		return back({ code });
	});
}
