import rateLimit from '@fastify/rate-limit';
import { generateRegistrationOptions } from '@simplewebauthn/server';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { selectRows, type Db } from './db.ts';
import { readSession, sameOrigin } from './session.ts';

const CHALLENGE_SECONDS = 5 * 60;
const FRESH_MS = 10 * 60 * 1000;
const RATE_LIMIT = { max: 10, timeWindow: '1 minute' };
// A session created in the last 10 minutes: adding a passkey needs a recent real authentication.
async function freshSession(db: Db, request: FastifyRequest) {
	const session = await readSession(db, request);
	return session !== null && Date.now() - Date.parse(`${session.createdAt.replace(' ', 'T')}Z`) < FRESH_MS ? session : null;
}

export function passkeyRoutes(app: FastifyInstance, publicOrigin: string, db: Db) {
	const rpID = new URL(publicOrigin).hostname;
	const guard = { preHandler: sameOrigin(publicOrigin), config: { rateLimit: RATE_LIMIT } };

	app.register(async (scope) => {
		await scope.register(rateLimit, { global: false });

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
	});
}
