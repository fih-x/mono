import cookie from '@fastify/cookie';
import Fastify from 'fastify';
import { accountRoutes } from './account.ts';
import type { Config } from './config.ts';
import type { CreditsConfig } from './credits/config.ts';
import { credits } from './credits/index.ts';
import type { Db } from './db.ts';
import { oauthRoutes } from './oauth.ts';
import { passkeyRoutes } from './passkeys.ts';
import { sessionRoutes } from './session.ts';
import { signupRoutes } from './signup.ts';

const BODY_LIMIT = 16 * 1024;

export function buildApp(config: Config & CreditsConfig, db: Db, logStream: { write(line: string): void }) {
	const app = Fastify({
		bodyLimit: BODY_LIMIT,
		trustProxy: '127.0.0.1',
		logger: {
			stream: logStream,
			serializers: {
				req: (request) => ({ method: request.method, route: request.routeOptions.url }),
			},
		},
	});
	// Replaces the default 404 handler, which logs the raw URL with its query string.
	app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));
	app.register(cookie);
	app.get('/api/health', async () => ({ ok: true }));
	sessionRoutes(app, config.publicOrigin, db);
	oauthRoutes(app, config.publicOrigin, db);
	passkeyRoutes(app, config.publicOrigin, db);
	app.register(signupRoutes, { publicOrigin: config.publicOrigin, db, providers: config.providers });
	app.register(accountRoutes, { prefix: '/api/account', db });
	app.register(credits, { prefix: '/api/credits', db, publicOrigin: config.publicOrigin, webhookSecret: config.webhookSecret, products: config.products, apiBase: config.apiBase, apiKey: config.apiKey });
	return app;
}
