import Fastify from 'fastify';

const BODY_LIMIT = 16 * 1024;

export function buildApp(logStream: { write(line: string): void }) {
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
	app.get('/api/health', async () => ({ ok: true }));
	return app;
}
