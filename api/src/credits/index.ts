import type { FastifyPluginAsync } from 'fastify';
import { webhook, type WebhookOptions } from './webhook.ts';

export const credits: FastifyPluginAsync<WebhookOptions> = async (app, { db, webhookSecret, products }) => {
	await app.register(webhook, { db, webhookSecret, products });
};
