import type { FastifyInstance } from 'fastify';
import { requireAccount } from './bearer.ts';
import { selectRows, type Db } from './db.ts';

const PROJECT_BODY = { type: 'object', required: ['region'], additionalProperties: false, properties: { region: { type: 'string', minLength: 1, maxLength: 500 } } };

// The project a chat request names (`?project=<id>`), the caller's own only, else undefined; without one, the caller's
// newest project, created when there is none yet (an account's first chat).
export async function projectOf(db: Db, accountId: string, project: unknown): Promise<string | undefined> {
	if (project !== undefined) {
		if (!/^\d{1,19}$/.test(String(project))) return undefined;
		const [row] = await selectRows(db, 'SELECT id FROM projects WHERE id = ? AND account_id = ?', [String(project), accountId]);
		return row === undefined ? undefined : String(row.id);
	}
	const outcome = await db([
		{ sql: "INSERT INTO projects (account_id, region) SELECT ?, '' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM projects WHERE account_id = ?)", params: [accountId, accountId] },
		{ sql: 'SELECT id FROM projects WHERE account_id = ? ORDER BY id DESC LIMIT 1', params: [accountId] },
	]);
	if (!outcome.ok) throw new Error(`project lookup rejected: ${outcome.code}`);
	return String(outcome.results[1]!.rows![0]!.id);
}

// Projects: each landing prompt starts one, with its own conversation (chat.ts, `?project=<id>`); the list reopens them.
export async function projectRoutes(app: FastifyInstance, { db }: { db: Db }) {
	app.addHook('preHandler', requireAccount(db));
	const shape = (row: Record<string, unknown>) => ({ id: String(row.id), region: String(row.region), createdAt: String(row.created_at) });

	app.get('/', async (request) => (await selectRows(db, 'SELECT id, region, created_at FROM projects WHERE account_id = ? ORDER BY id DESC', [request.accountId])).map(shape));

	app.post<{ Body: { region: string } }>('/', { schema: { body: PROJECT_BODY } }, async (request, reply) => {
		const region = request.body.region.trim();
		if (region === '') return reply.code(400).send({ error: 'region_required' });
		const outcome = await db([{ sql: 'INSERT INTO projects (account_id, region) VALUES (?, ?)', params: [request.accountId, region] }]);
		if (!outcome.ok) throw new Error(`project insert rejected: ${outcome.code}`);
		const [row] = await selectRows(db, 'SELECT id, region, created_at FROM projects WHERE id = ?', [outcome.results[0]!.insertId!]);
		return reply.code(201).send(shape(row!));
	});
}
