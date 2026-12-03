import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { requireAccount } from '../src/bearer.ts';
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
