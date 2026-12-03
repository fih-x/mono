import type { FastifyInstance } from 'fastify';
import { requireAccount } from './bearer.ts';
import type { Db } from './db.ts';
import { COOKIE_OPTIONS, SESSION_COOKIE } from './session.ts';

const REAUTH_MS = 10 * 60 * 1000;
const NAME_BODY = { type: 'object', required: ['name'], additionalProperties: false, properties: { name: { type: 'string', minLength: 1, maxLength: 64 } } };
const PASSKEY_PARAMS = { type: 'object', required: ['id'], properties: { id: { type: 'string', minLength: 1, maxLength: 1366 } } };

// MySQL DATETIME strings are UTC 'YYYY-MM-DD HH:MM:SS'; the API speaks ISO 8601.
function iso(value: unknown) {
	return value === null ? null : `${String(value).replace(' ', 'T')}Z`;
}

async function readAccount(db: Db, accountId: string) {
	const outcome = await db([
		{ sql: 'SELECT id, email, display_name, created_at FROM accounts WHERE id = ?', params: [accountId] },
		{ sql: 'SELECT provider, created_at FROM identities WHERE account_id = ? ORDER BY created_at', params: [accountId] },
		{ sql: 'SELECT credential_id, created_at, last_used_at FROM passkeys WHERE account_id = ? ORDER BY created_at', params: [accountId] },
	]);
	if (!outcome.ok) throw new Error(`account read rejected: ${outcome.code}`);
	const [accounts, identities, passkeys] = outcome.results.map((result) => result.rows ?? []);
	const account = accounts![0]!;
	return {
		id: String(account.id),
		email: account.email,
		name: account.display_name,
		createdAt: iso(account.created_at),
		identities: identities!.map((identity) => ({ provider: identity.provider, createdAt: iso(identity.created_at) })),
		passkeys: passkeys!.map((passkey) => ({ id: passkey.credential_id, createdAt: iso(passkey.created_at), lastUsedAt: iso(passkey.last_used_at) })),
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
	app.delete('/', async (request, reply) => {
		if (!(Date.now() - Date.parse(String(iso(request.authTime))) <= REAUTH_MS)) return reply.code(403).send({ error: 'reauth_required' });
		const outcome = await db([{ sql: 'DELETE FROM accounts WHERE id = ?', params: [request.accountId] }]);
		if (!outcome.ok) throw new Error(`account delete rejected: ${outcome.code}`);
		return reply.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS).code(204).send();
	});

	// Locks the caller's passkeys, then deletes the given one unless it is the last: passkeys are the only way back in.
	app.delete<{ Params: { id: string } }>('/passkeys/:id', { schema: { params: PASSKEY_PARAMS } }, async (request, reply) => {
		const outcome = await db([
			{ sql: 'SELECT credential_id FROM passkeys WHERE account_id = ? FOR UPDATE', params: [request.accountId] },
			{
				sql: 'DELETE FROM passkeys WHERE credential_id = ? AND account_id = ? AND (SELECT n FROM (SELECT COUNT(*) AS n FROM passkeys WHERE account_id = ?) AS t) > 1',
				params: [request.params.id, request.accountId, request.accountId],
			},
		]);
		if (!outcome.ok) throw new Error(`passkey delete rejected: ${outcome.code}`);
		const [owned, deleted] = outcome.results;
		if (deleted!.affectedRows === 1) return reply.code(204).send();
		if (owned!.rows!.some((row) => row.credential_id === request.params.id)) return reply.code(409).send({ error: 'last_passkey' });
		return reply.code(404).send({ error: 'not_found' });
	});
}
