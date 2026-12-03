import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { requireAccount } from '../src/bearer.ts';
import type { Db } from '../src/db.ts';
import { hashToken, startSession } from '../src/session.ts';
import { fakeDb, TEST_CONFIG } from './helpers.ts';

test('session cookie is __Host-, HttpOnly, Secure, SameSite=Lax and only its hash is stored', async () => {
	const { db, statements } = fakeDb();
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	app.get('/test/session', async (_request, reply) => startSession(db, reply, '7', 'full').then(() => ({})));
	const response = await app.inject({ method: 'GET', url: '/test/session' });
	const header = String(response.headers['set-cookie']);
	assert.match(header, /^__Host-mono_session=[\w-]{43}; Max-Age=604800; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
	const token = header.split(/[=;]/)[1] ?? '';
	assert.deepEqual(statements[0]?.params, [hashToken(token), '7', 'full']);
});

test('a rejected session insert sets no cookie', async () => {
	const db: Db = async () => ({ ok: false, code: 'ER_NO_REFERENCED_ROW_2', statement: 0 });
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	app.get('/test/session', async (_request, reply) => startSession(db, reply, '7', 'full').then(() => ({})));
	const response = await app.inject({ method: 'GET', url: '/test/session' });
	assert.equal(response.statusCode, 500);
	assert.equal(response.headers['set-cookie'], undefined);
});

test('sign-out rejects a foreign or missing Origin before touching the session', async () => {
	const { db, statements } = fakeDb();
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	for (const headers of [{ origin: 'https://evil.test' }, {}]) {
		const response = await app.inject({ method: 'POST', url: '/api/auth/sign-out', headers: { ...headers, cookie: '__Host-mono_session=t' } });
		assert.equal(response.statusCode, 403);
	}
	assert.equal(statements.length, 0);
	const response = await app.inject({ method: 'POST', url: '/api/auth/sign-out', headers: { origin: TEST_CONFIG.publicOrigin, cookie: '__Host-mono_session=t' } });
	assert.equal(response.statusCode, 204);
	assert.deepEqual(statements[0]?.params, [hashToken('t')]);
	assert.match(String(response.headers['set-cookie']), /^__Host-mono_session=; Max-Age=0; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax$/);
});

test('sign-out revokes the presented access token', async () => {
	const token = 'a'.repeat(43);
	const live = new Set<unknown>([hashToken(token)]);
	const db: Db = async ([statement]) => {
		const { sql, params } = statement ?? { sql: '', params: [] };
		if (sql.startsWith('DELETE FROM access_tokens')) live.delete(params[0]);
		return { ok: true, results: [{ rows: sql.includes('FROM access_tokens') && live.has(params[0]) ? [{ account_id: '7', auth_time: '2026-01-01 00:00:00' }] : [], affectedRows: 1 }] };
	};
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	app.get('/test/me', { preHandler: requireAccount(db) }, async () => ({}));
	const authorization = `Bearer ${token}`;
	assert.equal((await app.inject({ url: '/test/me', headers: { authorization } })).statusCode, 200);
	assert.equal((await app.inject({ method: 'POST', url: '/api/auth/sign-out', headers: { authorization, origin: TEST_CONFIG.publicOrigin } })).statusCode, 204);
	assert.equal((await app.inject({ url: '/test/me', headers: { authorization } })).statusCode, 401);
});
