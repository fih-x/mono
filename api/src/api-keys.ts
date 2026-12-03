import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { iso } from './account.ts';
import { accessTokenOnly, requireAccount } from './bearer.ts';
import { selectRows, type Db, type Row } from './db.ts';
import { hashToken } from './session.ts';

const PREFIX_LENGTH = 10;
const ID_PARAMS = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^[0-9]{1,20}$' } } };

function view(row: Row) {
	return { id: String(row.id), prefix: row.prefix, createdAt: iso(row.created_at) };
}

// The signed-in user (access token only) creates, lists and revokes API keys. A key is shown once and stored only as its hash.
export async function apiKeyRoutes(app: FastifyInstance, { db }: { db: Db }) {
	app.addHook('preHandler', requireAccount(db));
	app.addHook('preHandler', accessTokenOnly);

	app.post('/', async (request, reply) => {
		const key = `ak_${randomBytes(32).toString('base64url')}`;
		const outcome = await db([
			{ sql: 'INSERT INTO api_keys (account_id, key_hash, prefix, created_at) VALUES (?, ?, ?, NOW())', params: [request.accountId, hashToken(key), key.slice(0, PREFIX_LENGTH)] },
			{ sql: 'SELECT id, prefix, created_at FROM api_keys WHERE id = LAST_INSERT_ID()', params: [] },
		]);
		if (!outcome.ok) throw new Error(`api key insert rejected: ${outcome.code}`);
		return reply.code(201).header('cache-control', 'no-store').send({ ...view(outcome.results[1]!.rows![0]!), key });
	});

	app.get('/', async (request) => (await selectRows(db, 'SELECT id, prefix, created_at FROM api_keys WHERE account_id = ? ORDER BY id DESC', [request.accountId])).map(view));

	app.delete<{ Params: { id: string } }>('/:id', { schema: { params: ID_PARAMS } }, async (request, reply) => {
		const outcome = await db([{ sql: 'DELETE FROM api_keys WHERE id = ? AND account_id = ?', params: [request.params.id, request.accountId] }]);
		if (!outcome.ok) throw new Error(`api key delete rejected: ${outcome.code}`);
		return outcome.results[0]?.affectedRows === 1 ? reply.code(204).send() : reply.code(404).send({ error: 'not_found' });
	});
}
