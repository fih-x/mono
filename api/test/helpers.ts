import type { Config } from '../src/config.ts';
import type { Db, Row, Statement } from '../src/db.ts';

export const TEST_CONFIG: Config = {
	port: 0,
	publicOrigin: 'https://example.test',
	trustProxy: '127.0.0.1',
	databaseUrl: 'http://database.test',
	databaseToken: 'database-token',
	providers: { google: { clientId: 'google-id', clientSecret: 'google-secret' } },
	anthropicApiKey: 'anthropic-key',
	keenableApiKey: 'keenable-key',
	webhookSecret: 'webhook-secret',
	products: new Map(),
	apiBase: 'https://creem.test',
	apiKey: 'creem-key',
	anthropicModel: 'test-model',
};

// Records every statement and answers each with the given rows.
export function fakeDb(rows: Row[] = []) {
	const statements: Statement[] = [];
	const db: Db = async (batch) => {
		statements.push(...batch);
		return { ok: true, results: batch.map(() => ({ rows, affectedRows: 1, insertId: '1' })) };
	};
	return { db, statements };
}
