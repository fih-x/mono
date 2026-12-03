import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { Config } from './config.ts';
import { selectRows, type Db } from './db.ts';
import { fetchProfile, startAuthorization, type ProviderName } from './providers.ts';
import { COOKIE_OPTIONS, startSession } from './session.ts';

const FLOW_COOKIE = '__Host-oauth';
const FLOW_SECONDS = 10 * 60;
const RATE_LIMIT = { max: 10, timeWindow: '1 minute' };
const PARAMS = { type: 'object', properties: { provider: { enum: ['google', 'github'] } }, required: ['provider'] };
const CALLBACK_QUERY = {
	type: 'object',
	properties: { code: { type: 'string', minLength: 1, maxLength: 2048 }, state: { type: 'string', minLength: 43, maxLength: 43 } },
};

type Route = { Params: { provider: ProviderName }; Querystring: { code?: string; state?: string } };

// Google/GitHub never log in. `start` creates an account (an existing identity or email is sent to our own passkey sign-in);
// `recover` re-verifies an existing identity. Both end in an enrollment session that may only register one passkey.
export async function signupRoutes(app: FastifyInstance, options: { publicOrigin: string; productName: string; db: Db; providers: Config['providers'] }) {
	await app.register(rateLimit, { global: false });
	const client = (provider: ProviderName) => ({ ...options.providers[provider], redirectUri: `${options.publicOrigin}/api/auth/oauth/${provider}/callback`, userAgent: options.productName });

	for (const intent of ['start', 'recover']) {
		app.get<Route>(`/api/auth/oauth/:provider/${intent}`, { schema: { params: PARAMS }, config: { rateLimit: RATE_LIMIT } }, async (request, reply) => {
			const { url, state, verifier } = startAuthorization(request.params.provider, client(request.params.provider));
			return reply.setCookie(FLOW_COOKIE, `${request.params.provider}.${intent}.${state}.${verifier}`, { ...COOKIE_OPTIONS, maxAge: FLOW_SECONDS }).redirect(url);
		});
	}

	app.get<Route>('/api/auth/oauth/:provider/callback', { schema: { params: PARAMS, querystring: CALLBACK_QUERY }, config: { rateLimit: RATE_LIMIT } }, async (request, reply) => {
		const { provider } = request.params;
		const [flowProvider, intent, state, verifier] = String(request.cookies[FLOW_COOKIE]).split('.');
		reply.clearCookie(FLOW_COOKIE, COOKIE_OPTIONS);
		// The provider answers ?error=… without a code when the user declines or it fails.
		if (request.query.code === undefined) return reply.redirect('/app/sign-in?error=provider_error');
		if (flowProvider !== provider || verifier === undefined || state !== request.query.state) return reply.code(400).send({ error: 'invalid_state' });
		const profile = await fetchProfile(provider, client(provider), request.query.code, verifier);
		if (profile === null) return reply.code(400).send({ error: 'unverified_email' });
		if (intent === 'recover') {
			// Found by provider identity only, never by email; an unknown identity creates nothing.
			const [identity] = await selectRows(options.db, 'SELECT account_id FROM identities WHERE provider = ? AND subject = ?', [provider, profile.subject]);
			if (identity === undefined) return reply.redirect('/app/sign-in?error=no_account');
			await startSession(options.db, reply, String(identity.account_id), 'enroll');
			return reply.redirect('/app/security');
		}
		const outcome = await options.db([
			{ sql: 'INSERT INTO accounts (email, created_at) VALUES (?, NOW())', params: [profile.email] },
			{ sql: 'INSERT INTO identities (provider, subject, account_id, created_at) VALUES (?, ?, LAST_INSERT_ID(), NOW())', params: [provider, profile.subject] },
		]);
		if (!outcome.ok && outcome.code === 'ER_DUP_ENTRY') return reply.redirect('/app/sign-in?error=account_exists');
		if (!outcome.ok) throw new Error(`signup rejected: ${outcome.code}`);
		await startSession(options.db, reply, String(outcome.results[0]?.insertId), 'enroll');
		return reply.redirect('/app/security');
	});
}
