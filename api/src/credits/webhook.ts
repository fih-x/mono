import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { Db } from '../db.ts';

type WebhookOptions = {
	db: Db;
	webhookSecret: string;
	products: ReadonlyMap<string, number>;
};

type CheckoutCompleted = {
	eventType: string;
	object: {
		order: { id: string; product: string; status: string };
		units: number;
		metadata?: { account_id?: string } | null;
	};
};

export const webhook: FastifyPluginAsync<WebhookOptions> = async (app, { db, webhookSecret, products }) => {
	app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
	app.post('/webhook', async (request, reply) => {
		const body = request.body as Buffer;
		const signature = Buffer.from(String(request.headers['creem-signature']));
		const expected = Buffer.from(createHmac('sha256', webhookSecret).update(body).digest('hex'));
		if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return reply.code(401).send();
		const event = JSON.parse(body.toString('utf8')) as CheckoutCompleted;
		if (event.eventType !== 'checkout.completed') return reply.code(200).send();
		const { order, units, metadata } = event.object;
		const creditsPerUnit = products.get(order.product);
		// Only whole positive units credit, for an order our checkout opened (it carries our account id in metadata; a payment
		// link or a dashboard order does not); anything else is acknowledged so Creem stops retrying.
		const accountId = metadata?.account_id;
		if (order.status !== 'paid' || creditsPerUnit === undefined || !Number.isSafeInteger(units) || units <= 0 || typeof accountId !== 'string') {
			request.log.warn({ order: order.id, product: order.product, status: order.status }, 'checkout not credited');
			return reply.code(200).send();
		}
		const credits = creditsPerUnit * units;
		const result = await db([
			{ sql: "INSERT INTO credit_ledger (account_id, delta, kind, ref) VALUES (?, ?, 'purchase', ?)", params: [accountId, credits, order.id] },
			{ sql: 'INSERT INTO credit_balances (account_id, balance) VALUES (?, ?) ON DUPLICATE KEY UPDATE balance = balance + ?', params: [accountId, credits, credits] },
		]);
		if (!result.ok && !(result.code === 'ER_DUP_ENTRY' && result.statement === 0)) throw new Error(`crediting failed: ${result.code}`);
		return reply.code(200).send();
	});
};
