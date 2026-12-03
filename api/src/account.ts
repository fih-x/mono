import type { FastifyInstance } from 'fastify';
import { accessTokenOnly, requireAccount } from './bearer.ts';
import type { Db } from './db.ts';
import { COOKIE_OPTIONS, SESSION_COOKIE } from './session.ts';

const REAUTH_MS = 10 * 60 * 1000;
const NAME_BODY = { type: 'object', required: ['name'], additionalProperties: false, properties: { name: { type: 'string', minLength: 1, maxLength: 64 } } };

// MySQL DATETIME strings are UTC 'YYYY-MM-DD HH:MM:SS'; the API speaks ISO 8601.
export function iso(value: unknown) {
	return value === null ? null : `${String(value).replace(' ', 'T')}Z`;
}

async function readAccount(db: Db, accountId: string) {
	const outcome = await db([
		{ sql: 'SELECT id, email, display_name, created_at FROM accounts WHERE id = ?', params: [accountId] },
		{ sql: 'SELECT provider, created_at FROM identities WHERE account_id = ? ORDER BY created_at', params: [accountId] },
	]);
	if (!outcome.ok) throw new Error(`account read rejected: ${outcome.code}`);
	const [accounts, identities] = outcome.results.map((result) => result.rows ?? []);
	const account = accounts![0]!;
	return {
		id: String(account.id),
		email: account.email,
		name: account.display_name,
		createdAt: iso(account.created_at),
		identities: identities!.map((identity) => ({ provider: identity.provider, createdAt: iso(identity.created_at) })),
	};
}

export async function accountRoutes(app: FastifyInstance, { db }: { db: Db }) {
	app.addHook('preHandler', requireAccount(db));

	app.get('/', async (request) => readAccount(db, request.accountId));

	app.patch<{ Body: { name: string } }>('/', { schema: { body: NAME_BODY } }, async (request) => {
		const outcome = await db([{ sql: 'UPDATE accounts SET display_name = ? WHERE id = ?', params: [request.body.name, request.accountId] }]);
		if (!outcome.ok) throw new Error(`rename rejected: ${outcome.code}`);
		return readAccount(db, request.accountId);
	});

	// Deletion needs a recent real sign-in; CASCADE removes every row that belongs to the account.
	app.delete('/', { preHandler: accessTokenOnly }, async (request, reply) => {
		if (!(Date.now() - Date.parse(String(iso(request.authTime))) <= REAUTH_MS)) return reply.code(403).send({ error: 'reauth_required' });
		const outcome = await db([{ sql: 'DELETE FROM accounts WHERE id = ?', params: [request.accountId] }]);
		if (!outcome.ok) throw new Error(`account delete rejected: ${outcome.code}`);
		return reply.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS).code(204).send();
	});
}
