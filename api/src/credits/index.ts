import type { FastifyPluginAsync } from 'fastify';
import type { Config } from '../config.ts';
import { requireAccount } from '../bearer.ts';
import { selectRows, type Db } from '../db.ts';
import { webhook } from './webhook.ts';

type CreditsOptions = Pick<Config, 'publicOrigin' | 'webhookSecret' | 'products' | 'apiBase' | 'apiKey'> & { db: Db };

const CHECKOUT_BODY = { type: 'object', required: ['product_id'], properties: { product_id: { type: 'string' } } } as const;

export const credits: FastifyPluginAsync<CreditsOptions> = async (app, { db, webhookSecret, products, apiBase, apiKey, publicOrigin }) => {
	await app.register(webhook, { db, webhookSecret, products });
	app.get('/products', async () => [...products].map(([product_id, credits]) => ({ product_id, credits })));
	// No balance row yet means the account has never bought credits. BIGINT arrives as a decimal string and stays one.
	app.get('/balance', { preHandler: requireAccount(db) }, async (request) => {
		const rows = await selectRows(db, 'SELECT balance FROM credit_balances WHERE account_id = ?', [request.accountId]);
		return { balance: String(rows[0]?.balance ?? 0) };
	});
	app.post<{ Body: { product_id: string } }>('/checkout', { preHandler: requireAccount(db), schema: { body: CHECKOUT_BODY } }, async (request, reply) => {
		if (!products.has(request.body.product_id)) return reply.code(400).send({ error: 'unknown_product' });
		const response = await fetch(`${apiBase}/v1/checkouts`, {
			method: 'POST',
			headers: { 'x-api-key': apiKey, 'content-type': 'application/json' },
			body: JSON.stringify({ product_id: request.body.product_id, success_url: `${publicOrigin}/app/#credits?paid`, metadata: { account_id: request.accountId } }),
		});
		if (!response.ok) {
			// A Creem refusal is an upstream failure, not ours: log its status only and answer 502.
			request.log.warn({ status: response.status }, 'creem refused the checkout');
			return reply.code(502).send({ error: 'checkout_unavailable' });
		}
		return { checkout_url: ((await response.json()) as { checkout_url: string }).checkout_url };
	});
};
