import type { Config } from '../src/config.ts';
import type { CreditsConfig } from '../src/credits/config.ts';
import type { Db, Row, Statement } from '../src/db.ts';

export const TEST_CONFIG: Config & CreditsConfig = {
	port: 0,
	publicOrigin: 'https://mono.test',
	databaseUrl: 'http://database.test',
	databaseToken: 'database-token',
	providers: { google: { clientId: 'google-id', clientSecret: 'google-secret' }, github: { clientId: 'github-id', clientSecret: 'github-secret' } },
	webhookSecret: 'webhook-secret',
	products: new Map(),
	apiBase: 'https://creem.test',
	apiKey: 'creem-key',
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
