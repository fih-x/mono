import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { Config } from './config.ts';
import { selectRows, type Db } from './db.ts';
import { AUTHORIZE_QUERY } from './oauth.ts';
import { fetchProfile, startAuthorization, type ProviderName } from './providers.ts';
import { COOKIE_OPTIONS, startSession } from './session.ts';

const FLOW_COOKIE = '__Host-oauth';
const FLOW_SECONDS = 10 * 60;
// A real authorize request is about 300 characters; a longer one is not carried, so the cookie stays far below 4 KB.
const RESUME_CHARS = 1024;
const RATE_LIMIT = { max: 10, timeWindow: '1 minute' };
const PARAMS = { type: 'object', properties: { provider: { enum: ['google'] } }, required: ['provider'] };
const CALLBACK_QUERY = {
	type: 'object',
	properties: { code: { type: 'string', minLength: 1, maxLength: 2048 }, state: { type: 'string', minLength: 43, maxLength: 43 } },
};

type Route = { Params: { provider: ProviderName }; Querystring: { code?: string; state?: string } };
type StartRoute = { Params: { provider: ProviderName }; Querystring: Record<string, string> };

// Google signs in and signs up: a known identity logs in, an unknown one creates its account. Identities are matched by
// (provider, subject) only, never by email; an email already used by another identity is sent to sign-in as account_exists.
export async function signupRoutes(app: FastifyInstance, options: { publicOrigin: string; db: Db; providers: Config['providers'] }) {
	await app.register(rateLimit, { global: false });
	const client = (provider: ProviderName) => ({ ...options.providers[provider], redirectUri: `${options.publicOrigin}/api/auth/oauth/${provider}/callback` });

	// Sign-in carries the authorize request it interrupted (only its known parameters, without prompt, which would send the
	// user back to sign-in after every login) in the flow cookie, so after login the user goes back through authorize to the
	// page that asked; authorize itself still admits only the registered client and exact redirect URIs.
	app.get<StartRoute>('/api/auth/oauth/:provider/start', { schema: { params: PARAMS, querystring: { type: 'object', properties: AUTHORIZE_QUERY.properties } }, config: { rateLimit: RATE_LIMIT } }, async (request, reply) => {
		const { url, state, verifier } = startAuthorization(request.params.provider, client(request.params.provider));
		const carried = new URLSearchParams(Object.entries(request.query).filter(([name]) => name in AUTHORIZE_QUERY.properties && name !== 'prompt')).toString();
		const resume = carried.length <= RESUME_CHARS ? carried : '';
		return reply.setCookie(FLOW_COOKIE, `${request.params.provider}.${state}.${verifier}.${Buffer.from(resume).toString('base64url')}`, { ...COOKIE_OPTIONS, maxAge: FLOW_SECONDS }).redirect(url);
	});

	app.get<Route>('/api/auth/oauth/:provider/callback', { schema: { params: PARAMS, querystring: CALLBACK_QUERY }, config: { rateLimit: RATE_LIMIT } }, async (request, reply) => {
		const { provider } = request.params;
		const [flowProvider, state, verifier, resume] = String(request.cookies[FLOW_COOKIE]).split('.');
		const next = resume ? `/api/oauth/authorize?${Buffer.from(resume, 'base64url').toString()}` : '/app/';
		reply.clearCookie(FLOW_COOKIE, COOKIE_OPTIONS);
		// The provider answers ?error=… without a code when the user declines or it fails.
		if (request.query.code === undefined) return reply.redirect('/app/sign-in?error=provider_error');
		if (flowProvider !== provider || verifier === undefined || state !== request.query.state) return reply.code(400).send({ error: 'invalid_state' });
		const profile = await fetchProfile(provider, client(provider), request.query.code, verifier);
		if (profile === null) return reply.code(400).send({ error: 'unverified_email' });
		const [identity] = await selectRows(options.db, 'SELECT account_id FROM identities WHERE provider = ? AND subject = ?', [provider, profile.subject]);
		if (identity !== undefined) {
			await startSession(options.db, reply, String(identity.account_id));
			return reply.redirect(next);
		}
		const outcome = await options.db([
			{ sql: 'INSERT INTO accounts (email, created_at) VALUES (?, NOW())', params: [profile.email] },
			{ sql: 'INSERT INTO identities (provider, subject, account_id, created_at) VALUES (?, ?, LAST_INSERT_ID(), NOW())', params: [provider, profile.subject] },
		]);
		if (!outcome.ok && outcome.code === 'ER_DUP_ENTRY') return reply.redirect('/app/sign-in?error=account_exists');
		if (!outcome.ok) throw new Error(`signup rejected: ${outcome.code}`);
		await startSession(options.db, reply, String(outcome.results[0]?.insertId));
		return reply.redirect(next);
	});
}
