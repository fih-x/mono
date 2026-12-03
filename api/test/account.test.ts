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

const utc = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().slice(0, 19).replace('T', ' ');

// Answers each statement by the table it reads or writes; logs are captured.
function setup(authTime = '2026-01-01 00:00:00', passkeysDeleted = 1) {
	const statements: Statement[] = [];
	const lines: string[] = [];
	const answer = (sql: string): Result => {
		if (sql.includes('FROM access_tokens')) return { rows: [{ account_id: '7', auth_time: authTime }] };
		if (sql.includes('FROM accounts')) return { rows: [ACCOUNT] };
		if (sql.includes('FROM identities')) return { rows: [IDENTITY] };
		if (sql.startsWith('DELETE FROM passkeys')) return { affectedRows: passkeysDeleted };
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

test('DELETE needs a sign-in under 10 minutes old, then deletes the account row and clears the session cookie', async () => {
	for (const authTime of [utc(11 * 60 * 1000), 'unparsable']) {
		const stale = setup(authTime);
		assert.deepEqual((await stale.app.inject({ method: 'DELETE', url: '/api/account', headers: AUTH })).json(), { error: 'reauth_required' }, authTime);
		assert.ok(!stale.statements.some((statement) => statement.sql.startsWith('DELETE')));
	}
	const fresh = setup(utc(60 * 1000));
	const response = await fresh.app.inject({ method: 'DELETE', url: '/api/account', headers: AUTH });
	assert.equal(response.statusCode, 204);
	assert.match(String(response.headers['set-cookie']), /^__Host-mono_session=;.*Expires=Thu, 01 Jan 1970/);
	assert.deepEqual(fresh.statements.filter((statement) => statement.sql.startsWith('DELETE')), [{ sql: 'DELETE FROM accounts WHERE id = ?', params: ['7'] }]);
});

test('a passkey is deleted only for its own account and never the last one', async () => {
	const deletePasskey = async (id: string, deleted: number) => {
		const { app, statements } = setup(undefined, deleted);
		const response = await app.inject({ method: 'DELETE', url: `/api/account/passkeys/${id}`, headers: AUTH });
		assert.deepEqual(statements.at(-1)?.params, [id, '7', '7']);
		return response.statusCode;
	};
	assert.equal(await deletePasskey('AbC', 1), 204);
	assert.equal(await deletePasskey('AbC', 0), 409);
	assert.equal(await deletePasskey('other-account-key', 0), 404);
});
