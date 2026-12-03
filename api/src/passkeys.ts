import rateLimit from '@fastify/rate-limit';
import { generateRegistrationOptions, verifyRegistrationResponse, type RegistrationResponseJSON } from '@simplewebauthn/server';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { selectRows, type Db } from './db.ts';
import { readSession, sameOrigin } from './session.ts';

const CHALLENGE_SECONDS = 5 * 60;
const FRESH_MS = 10 * 60 * 1000;
const RATE_LIMIT = { max: 10, timeWindow: '1 minute' };
const RESPONSE_BODY = {
	type: 'object',
	properties: { response: { type: 'object', properties: { response: { type: 'object', properties: { clientDataJSON: { type: 'string', pattern: '^[\\w-]{1,4096}$' } }, required: ['clientDataJSON'] } }, required: ['response'] } },
	required: ['response'],
};

// A session created in the last 10 minutes: adding a passkey needs a recent real authentication.
async function freshSession(db: Db, request: FastifyRequest) {
	const session = await readSession(db, request);
	return session !== null && Date.now() - Date.parse(`${session.createdAt.replace(' ', 'T')}Z`) < FRESH_MS ? session : null;
}

// Deletes the challenge the response signed, if it is live and was issued to `accountId`: true at most once.
async function consumeChallenge(db: Db, clientDataJSON: string, accountId: string | null) {
	const { challenge } = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString()) as { challenge: string };
	const outcome = await db([{ sql: 'DELETE FROM webauthn_challenges WHERE challenge = ? AND account_id <=> ? AND expires_at > NOW()', params: [String(challenge), accountId] }]);
	return outcome.ok && outcome.results[0]?.affectedRows === 1 ? String(challenge) : null;
}

export function passkeyRoutes(app: FastifyInstance, publicOrigin: string, db: Db) {
	const rpID = new URL(publicOrigin).hostname;
	const guard = { preHandler: sameOrigin(publicOrigin), config: { rateLimit: RATE_LIMIT } };

	app.register(async (scope) => {
		await scope.register(rateLimit, { global: false });
		// simplewebauthn throws on invalid responses, quoting response values: log the error class only.
		scope.setErrorHandler((error: { name: string; statusCode?: number }, request, reply) => {
			request.log.error({ type: error.name }, 'passkey request failed');
			return reply.code(error.statusCode ?? 500).send({ error: 'passkey_request_failed' });
		});

		scope.post('/api/auth/passkeys/register/options', guard, async (request, reply) => {
			const session = await freshSession(db, request);
			if (session === null) return reply.code(403).send({ error: 'reauth_required' });
			const [account] = await selectRows(db, 'SELECT email FROM accounts WHERE id = ?', [session.accountId]);
			const existing = await selectRows(db, 'SELECT credential_id FROM passkeys WHERE account_id = ?', [session.accountId]);
			const options = await generateRegistrationOptions({
				rpName: rpID,
				rpID,
				userName: String(account?.email),
				userID: new TextEncoder().encode(session.accountId),
				attestationType: 'none',
				excludeCredentials: existing.map((row) => ({ id: String(row.credential_id) })),
				authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
			});
			const outcome = await db([{ sql: `INSERT INTO webauthn_challenges (challenge, account_id, expires_at) VALUES (?, ?, NOW() + INTERVAL ${CHALLENGE_SECONDS} SECOND)`, params: [options.challenge, session.accountId] }]);
			if (!outcome.ok) throw new Error(`challenge insert rejected: ${outcome.code}`);
			return options;
		});

		scope.post<{ Body: { response: RegistrationResponseJSON } }>('/api/auth/passkeys/register/verify', { ...guard, schema: { body: RESPONSE_BODY } }, async (request, reply) => {
			const session = await freshSession(db, request);
			if (session === null) return reply.code(403).send({ error: 'reauth_required' });
			const { response } = request.body;
			const challenge = await consumeChallenge(db, response.response.clientDataJSON, session.accountId);
			if (challenge === null) return reply.code(400).send({ error: 'invalid_passkey' });
			const { verified, registrationInfo } = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: publicOrigin, expectedRPID: rpID, requireUserVerification: true });
			if (!verified || registrationInfo === undefined) return reply.code(400).send({ error: 'invalid_passkey' });
			const { credential } = registrationInfo;
			const outcome = await db([{
				sql: 'INSERT INTO passkeys (credential_id, account_id, public_key, counter, created_at) VALUES (?, ?, ?, ?, NOW())',
				params: [credential.id, session.accountId, Buffer.from(credential.publicKey).toString('base64url'), credential.counter],
			}]);
			if (!outcome.ok) throw new Error(`passkey insert rejected: ${outcome.code}`);
			return reply.code(204).send();
		});
	});
}
