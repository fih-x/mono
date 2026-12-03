import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Row, Statement } from '../src/db.ts';
import { hashToken } from '../src/session.ts';
import { TEST_CONFIG } from './helpers.ts';

const TOKEN = { authorization: `Bearer ${'t'.repeat(43)}` };

// Any access token belongs to account 7; api_keys is a small in-memory table that honours the account in every clause.
function keyStore() {
	const statements: Statement[] = [];
	const lines: string[] = [];
	const keys = new Map<string, Row>([['9', { id: '9', account_id: '8', key_hash: 'other', prefix: 'ak_other00', created_at: '2026-01-01 00:00:00' }]]);
	const answer = ({ sql, params }: Statement) => {
		if (sql.includes('FROM access_tokens')) return { rows: [{ account_id: '7', auth_time: '2026-01-01 00:00:00' }] };
		if (sql.startsWith('INSERT INTO api_keys')) keys.set(String(keys.size + 10), { id: String(keys.size + 10), account_id: params[0] ?? null, key_hash: params[1] ?? null, prefix: params[2] ?? null, created_at: '2026-01-02 00:00:00' });
		if (sql.includes('id = LAST_INSERT_ID()')) return { rows: [[...keys.values()].at(-1)!] };
		if (sql.includes('WHERE key_hash = ?')) return { rows: [...keys.values()].filter((key) => key.key_hash === params[0]) };
		if (sql.includes('WHERE account_id = ?')) return { rows: [...keys.values()].filter((key) => key.account_id === params[0]).reverse() };
		if (sql.startsWith('DELETE FROM api_keys')) return { affectedRows: keys.get(String(params[0]))?.account_id === params[1] && keys.delete(String(params[0])) ? 1 : 0 };
		return { affectedRows: 1 };
	};
	const db: Db = async (batch) => (statements.push(...batch), { ok: true, results: batch.map(answer) });
	const app = buildApp(TEST_CONFIG, db, { write: (line) => lines.push(line) });
	return { app, statements, lines, keys };
}

test('a created key is shown once, stored only as its hash, listed without it, and works as a bearer', async () => {
	const { app, statements, lines } = keyStore();
	const created = await app.inject({ method: 'POST', url: '/api/account/api-keys', headers: TOKEN });
	const { id, prefix, createdAt, key } = created.json();
	assert.deepEqual([created.statusCode, created.headers['cache-control'], prefix, createdAt], [201, 'no-store', key.slice(0, 10), '2026-01-02T00:00:00Z']);
	assert.match(key, /^ak_[\w-]{43}$/);
	assert.deepEqual(statements.find((statement) => statement.sql.startsWith('INSERT'))?.params, ['7', hashToken(key), prefix]);
	assert.deepEqual((await app.inject({ url: '/api/account/api-keys', headers: TOKEN })).json(), [{ id, prefix, createdAt }]);
	assert.equal((await app.inject({ url: '/api/credits/balance', headers: { authorization: `Bearer ${key}` } })).statusCode, 200);
	assert.ok(!lines.join('').includes(key));
});

test('a revoked key stops working, and another account\'s key cannot be revoked', async () => {
	const { app, keys } = keyStore();
	const { id, key } = (await app.inject({ method: 'POST', url: '/api/account/api-keys', headers: TOKEN })).json();
	assert.equal((await app.inject({ method: 'DELETE', url: '/api/account/api-keys/9', headers: TOKEN })).statusCode, 404);
	assert.ok(keys.has('9'));
	assert.equal((await app.inject({ method: 'DELETE', url: `/api/account/api-keys/${id}`, headers: TOKEN })).statusCode, 204);
	assert.equal((await app.inject({ url: '/api/account', headers: { authorization: `Bearer ${key}` } })).statusCode, 401);
});

test('an API key cannot create, list or revoke keys', async () => {
	const { app, statements } = keyStore();
	const { key } = (await app.inject({ method: 'POST', url: '/api/account/api-keys', headers: TOKEN })).json();
	const asKey = { authorization: `Bearer ${key}` };
	for (const [method, url] of [['POST', '/api/account/api-keys'], ['GET', '/api/account/api-keys'], ['DELETE', '/api/account/api-keys/9']] as const) {
		const response = await app.inject({ method, url, headers: asKey });
		assert.deepEqual([response.statusCode, response.json()], [403, { error: 'access_token_required' }], `${method} ${url}`);
	}
	assert.equal(statements.filter((statement) => /^(INSERT|DELETE)/.test(statement.sql)).length, 1);
});
