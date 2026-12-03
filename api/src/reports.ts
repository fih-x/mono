import type { FastifyInstance } from 'fastify';
import { requireAccount } from './bearer.ts';
import type { Db } from './db.ts';
import { reportPrice } from './pricing.ts';

export const REPORT_REQUEST = {
	query: { type: 'string', minLength: 1, maxLength: 500 },
	urls: { type: 'array', minItems: 1, maxItems: 10, uniqueItems: true, items: { type: 'string', pattern: '^https://[^\\s]+$', maxLength: 2048 } },
};
const QUOTE_BODY = { type: 'object', required: ['query', 'urls'], additionalProperties: false, properties: REPORT_REQUEST };

// Reports on chosen sources: the price depends only on how many sources are fetched.
export async function reportRoutes(app: FastifyInstance, { db }: { db: Db }) {
	app.addHook('preHandler', requireAccount(db));

	app.post<{ Body: { query: string; urls: string[] } }>('/quote', { schema: { body: QUOTE_BODY } }, async (request) => ({ price: reportPrice(request.body.urls.length) }));
}
