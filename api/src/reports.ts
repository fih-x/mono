import type { FastifyInstance } from 'fastify';
import { iso } from './account.ts';
import { requireAccount } from './bearer.ts';
import { selectRows, type Db, type Row } from './db.ts';
import { reportPrice } from './pricing.ts';

export const REPORT_REQUEST = {
	query: { type: 'string', minLength: 1, maxLength: 500 },
	urls: { type: 'array', minItems: 1, maxItems: 10, uniqueItems: true, items: { type: 'string', pattern: '^https://[^\\s]+$', maxLength: 2048 } },
};
const ID_PARAMS = { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^[0-9]{1,20}$' } } };
const QUOTE_BODY = { type: 'object', required: ['query', 'urls'], additionalProperties: false, properties: REPORT_REQUEST };

function view(row: Row) {
	return { id: String(row.id), query: row.query, sources: row.sources, price: Number(row.price), status: row.status, body: row.body, createdAt: iso(row.created_at) };
}

// The caller's report, or null for anyone else's.
async function readReport(db: Db, accountId: string, id: string) {
	const [row] = await selectRows(db, 'SELECT id, query, sources, price, status, body, created_at FROM reports WHERE id = ? AND account_id = ?', [id, accountId]);
	return row === undefined ? null : view(row);
}

// Reports on chosen sources: the price depends only on how many sources are fetched.
export async function reportRoutes(app: FastifyInstance, { db }: { db: Db }) {
	app.addHook('preHandler', requireAccount(db));

	app.post<{ Body: { query: string; urls: string[] } }>('/quote', { schema: { body: QUOTE_BODY } }, async (request) => ({ price: reportPrice(request.body.urls.length) }));

	app.get('/', async (request) => {
		const rows = await selectRows(db, 'SELECT id, query, price, status, created_at FROM reports WHERE account_id = ? ORDER BY id DESC', [request.accountId]);
		return rows.map((row) => ({ id: String(row.id), query: row.query, price: Number(row.price), status: row.status, createdAt: iso(row.created_at) }));
	});

	app.get<{ Params: { id: string } }>('/:id', { schema: { params: ID_PARAMS } }, async (request, reply) => {
		const report = await readReport(db, request.accountId, request.params.id);
		return report === null ? reply.code(404).send({ error: 'not_found' }) : report;
	});
}
