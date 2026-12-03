import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Result, Statement } from '../src/db.ts';
import { TEST_CONFIG } from './helpers.ts';

const AUTH = { authorization: `Bearer ${'a'.repeat(43)}` };
const EMAIL = 'email-sentinel@example.com';
const ACCOUNT = { id: '7', email: EMAIL, display_name: 'Ada', created_at: '2026-01-01 00:00:00' };
const IDENTITY = { provider: 'github', created_at: '2026-01-01 00:00:00' };
const PASSKEY = { credential_id: 'AbC', created_at: '2026-01-02 00:00:00', last_used_at: null };

// Answers each statement by the table it reads or writes; logs are captured.
function setup() {
	const statements: Statement[] = [];
	const lines: string[] = [];
	const answer = (sql: string): Result => {
		if (sql.includes('FROM access_tokens')) return { rows: [{ account_id: '7', auth_time: '2026-01-01 00:00:00' }] };
		if (sql.includes('FROM accounts')) return { rows: [ACCOUNT] };
		if (sql.includes('FROM identities')) return { rows: [IDENTITY] };
		if (sql.includes('FROM passkeys')) return { rows: [PASSKEY] };
		return { affectedRows: 1 };
	};
	const db: Db = async (batch) => {
		statements.push(...batch);
		return { ok: true, results: batch.map(({ sql }) => answer(sql)) };
	};
	const app = buildApp(TEST_CONFIG, db, { write: (line) => lines.push(line) });
	return { app, statements, lines };
}

test('GET returns the caller account with identities and passkeys, dates in ISO 8601', async () => {
	const { app, statements } = setup();
	assert.equal((await app.inject({ url: '/api/account' })).statusCode, 401);
	assert.deepEqual((await app.inject({ url: '/api/account', headers: AUTH })).json(), {
		id: '7',
		email: EMAIL,
		name: 'Ada',
		createdAt: '2026-01-01T00:00:00Z',
		identities: [{ provider: 'github', createdAt: '2026-01-01T00:00:00Z' }],
		passkeys: [{ id: 'AbC', createdAt: '2026-01-02T00:00:00Z', lastUsedAt: null }],
	});
	assert.ok(statements.slice(1).every((statement) => statement.params[0] === '7'));
});

test('PATCH renames only with a 1-64 character name', async () => {
	const { app, statements } = setup();
	const patch = (payload: object) => app.inject({ method: 'PATCH', url: '/api/account', headers: AUTH, payload });
	for (const payload of [{}, { name: '' }, { name: 'x'.repeat(65) }, { name: { first: 'Ada' } }]) assert.equal((await patch(payload)).statusCode, 400, JSON.stringify(payload));
	assert.ok(!statements.some((statement) => statement.sql.startsWith('UPDATE')));
	assert.equal((await patch({ name: 'Grace' })).json().name, 'Ada');
	assert.deepEqual(statements.find((statement) => statement.sql.startsWith('UPDATE'))?.params, ['Grace', '7']);
});

test('logs carry no email', async () => {
	const { app, lines } = setup();
	await app.inject({ url: '/api/account', headers: AUTH });
	await app.inject({ method: 'PATCH', url: '/api/account', headers: AUTH, payload: { name: EMAIL } });
	assert.ok(lines.length > 0);
	assert.ok(!lines.join('\n').includes('email-sentinel'));
});
