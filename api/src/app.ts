import cookie from '@fastify/cookie';
import Fastify from 'fastify';
import { accountRoutes } from './account.ts';
import { apiKeyRoutes } from './api-keys.ts';
import { chatRoutes } from './chat.ts';
import { projectRoutes } from './projects.ts';
import type { Config } from './config.ts';
import { credits } from './credits/index.ts';
import type { Db } from './db.ts';
import { createKeenable } from './keenable.ts';
import { createAnthropic } from './llm.ts';
import { oauthRoutes } from './oauth.ts';
import { reportRoutes } from './reports.ts';
import { searchRoutes } from './search.ts';
import { sessionRoutes } from './session.ts';
import { signupRoutes } from './signup.ts';

const BODY_LIMIT = 16 * 1024;

export function buildApp(config: Config, db: Db, logStream: { write(line: string): void }) {
	const app = Fastify({
		bodyLimit: BODY_LIMIT,
		trustProxy: config.trustProxy,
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
	sessionRoutes(app, config.publicOrigin, db);
	oauthRoutes(app, config.publicOrigin, db);
	app.register(signupRoutes, { publicOrigin: config.publicOrigin, db, providers: config.providers });
	app.register(accountRoutes, { prefix: '/api/account', db });
	app.register(apiKeyRoutes, { prefix: '/api/account/api-keys', db });
	app.register(projectRoutes, { prefix: '/api/projects', db });
	app.register(chatRoutes, { prefix: '/api/chat', db, apiKey: config.anthropicApiKey, keenableApiKey: config.keenableApiKey });
	const keenable = createKeenable(config.keenableApiKey);
	const llm = createAnthropic(config.anthropicApiKey, config.anthropicModel);
	app.register(reportRoutes, { prefix: '/api/reports', db, keenable, llm });
	app.register(searchRoutes, { db, keenable, llm });
	app.register(credits, { prefix: '/api/credits', db, publicOrigin: config.publicOrigin, webhookSecret: config.webhookSecret, products: config.products, apiBase: config.apiBase, apiKey: config.apiKey });
	return app;
}
