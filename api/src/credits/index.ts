import type { FastifyPluginAsync } from 'fastify';
import { requireAccount } from '../bearer.ts';
import type { Db } from '../db.ts';
import type { CreditsConfig } from './config.ts';
import { webhook } from './webhook.ts';

export type CreditsOptions = CreditsConfig & { db: Db; publicOrigin: string };

const CHECKOUT_BODY = { type: 'object', required: ['product_id'], properties: { product_id: { type: 'string' } } } as const;

export const credits: FastifyPluginAsync<CreditsOptions> = async (app, { db, webhookSecret, products, apiBase, apiKey, publicOrigin }) => {
	await app.register(webhook, { db, webhookSecret, products });
	app.get('/products', async () => [...products].map(([product_id, credits]) => ({ product_id, credits })));
	app.post<{ Body: { product_id: string } }>('/checkout', { preHandler: requireAccount(db), schema: { body: CHECKOUT_BODY } }, async (request, reply) => {
		if (!products.has(request.body.product_id)) return reply.code(400).send({ error: 'unknown_product' });
		const response = await fetch(`${apiBase}/v1/checkouts`, {
			method: 'POST',
			headers: { 'x-api-key': apiKey, 'content-type': 'application/json' },
			body: JSON.stringify({ product_id: request.body.product_id, success_url: `${publicOrigin}/app/`, metadata: { account_id: request.accountId } }),
		});
		if (!response.ok) throw new Error(`creem answered ${response.status}`);
		return { checkout_url: ((await response.json()) as { checkout_url: string }).checkout_url };
	});
};
