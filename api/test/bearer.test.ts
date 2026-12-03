import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { requireAccount } from '../src/bearer.ts';
import type { Db, Statement } from '../src/db.ts';
import { hashToken } from '../src/session.ts';
import { fakeDb, TEST_CONFIG } from './helpers.ts';

const TOKEN = 'a'.repeat(43);

function appWith(rows: { account_id: string; auth_time: string }[]) {
	const { db, statements } = fakeDb(rows);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	app.get('/test/me', { preHandler: requireAccount(db) }, async (request) => ({ accountId: request.accountId }));
	return { app, statements };
}

test('requireAccount answers 401 without a live bearer token', async () => {
	const { app, statements } = appWith([]);
	assert.equal((await app.inject({ url: '/test/me' })).statusCode, 401);
	assert.equal((await app.inject({ url: '/test/me', headers: { authorization: `Bearer ${TOKEN}` } })).statusCode, 401);
	assert.deepEqual(statements.map((statement) => statement.params), [[hashToken(TOKEN)]]);
});

test('requireAccount exposes the account of a live token', async () => {
	const { app } = appWith([{ account_id: '7', auth_time: '2026-01-01 00:00:00' }]);
	const response = await app.inject({ url: '/test/me', headers: { authorization: `Bearer ${TOKEN}` } });
	assert.deepEqual(response.json(), { accountId: '7' });
});

// Answers access-token and API-key lookups from the given live hashes.
function keyApp(liveKeys: string[]) {
	const statements: Statement[] = [];
	const db: Db = async (batch) => {
		statements.push(...batch);
		const [{ sql, params }] = batch as [Statement];
		const live = sql.includes('FROM api_keys') && liveKeys.map(hashToken).includes(String(params[0]));
		return { ok: true, results: [{ rows: live ? [{ account_id: '7' }] : [] }] };
	};
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	app.get('/test/me', { preHandler: requireAccount(db) }, async (request) => ({ accountId: request.accountId, kind: request.authKind }));
	return { app, statements };
}

const KEY = `ak_${'k'.repeat(43)}`;

test('an API key authenticates by its hash in api_keys; the bearer format alone decides which table is asked', async () => {
	const { app, statements } = keyApp([KEY]);
	const me = (authorization: string) => app.inject({ url: '/test/me', headers: { authorization } });
	assert.deepEqual((await me(`Bearer ${KEY}`)).json(), { accountId: '7', kind: 'key' });
	assert.deepEqual(statements.map(({ sql, params }) => [sql.includes('FROM api_keys'), params]), [[true, [hashToken(KEY)]]]);
	assert.equal((await me(`Bearer ak_${'x'.repeat(43)}`)).statusCode, 401);
	for (const malformed of [`Bearer ak_${'k'.repeat(42)}`, `Bearer ${KEY}x`, KEY]) assert.equal((await me(malformed)).statusCode, 401, malformed);
	assert.equal(statements.length, 2);
});

test('an API key cannot delete the account', async () => {
	const { app, statements } = keyApp([KEY]);
	const response = await app.inject({ method: 'DELETE', url: '/api/account', headers: { authorization: `Bearer ${KEY}` } });
	assert.deepEqual([response.statusCode, response.json()], [403, { error: 'access_token_required' }]);
	assert.ok(statements.every((statement) => !statement.sql.startsWith('DELETE')));
});
