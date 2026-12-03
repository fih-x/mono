import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Outcome, Statement } from '../src/db.ts';
import { TEST_CONFIG } from './helpers.ts';

const GOOGLE_USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';

// Runs a Google `intent` (start or recover), then the provider redirect back to `callbackProvider`'s callback with the given state (or `query`).
async function signup(insert: Outcome, state?: string, callbackProvider = 'google', query?: string, intent = 'start') {
	const statements: Statement[] = [];
	const lines: string[] = [];
	const db: Db = async (batch) => (statements.push(...batch), statements.length > 2 ? { ok: true, results: [{}] } : insert);
	mock.method(globalThis, 'fetch', async (url: string) => Response.json(url === GOOGLE_USERINFO ? { sub: 'g1', email: 'a@x.test', email_verified: true } : { access_token: 'provider-token' }));
	const app = buildApp(TEST_CONFIG, db, { write: (line) => lines.push(line) });
	const start = await app.inject({ url: `/api/auth/oauth/google/${intent}` });
	const flow = String(start.headers['set-cookie']).split(';')[0] ?? '';
	const flowState = state ?? new URL(String(start.headers.location)).searchParams.get('state');
	const callback = await app.inject({ url: `/api/auth/oauth/${callbackProvider}/callback?${query ?? `code=CODE_SENTINEL&state=${flowState}`}`, headers: { cookie: flow } });
	return { start, callback, statements, log: lines.join('') };
}

const CREATED: Outcome = { ok: true, results: [{ affectedRows: 1, insertId: '7' }, { affectedRows: 1, insertId: '0' }] };

test('callback with a state other than the flow cookie creates nothing', async () => {
	const { callback, statements } = await signup(CREATED, 'x'.repeat(43));
	assert.equal(callback.statusCode, 400);
	assert.equal(statements.length, 0);
});

test('a flow cookie from another provider creates nothing', async () => {
	const { callback, statements } = await signup(CREATED, undefined, 'github');
	assert.deepEqual([callback.statusCode, statements.length], [400, 0]);
});

test('a provider error callback clears the flow cookie and goes to sign-in', async () => {
	const { callback, statements } = await signup(CREATED, undefined, 'google', 'error=access_denied');
	assert.equal(callback.headers.location, '/app/sign-in?error=provider_error');
	assert.match(String(callback.headers['set-cookie']), /^__Host-mono_oauth=;.*Expires=Thu, 01 Jan 1970/);
	assert.equal(statements.length, 0);
});

test('signup creates account and identity, starts a session, and logs no secrets', async () => {
	const { start, callback, statements, log } = await signup(CREATED);
	assert.match(String(start.headers['set-cookie']), /^__Host-mono_oauth=google\.start\.[\w-]{43}\.[\w-]{43}; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
	assert.equal(callback.headers.location, '/app/security');
	assert.deepEqual(statements.map((statement) => statement.params), [['a@x.test'], ['google', 'g1'], [statements[2]?.params[0] ?? '', '7', 'enroll']]);
	assert.match(String(callback.headers['set-cookie']), /__Host-mono_session=[\w-]{43}; Max-Age=600;/);
	for (const secret of ['CODE_SENTINEL', 'a@x.test', 'provider-token', 'mono_oauth=']) assert.ok(!log.includes(secret), secret);
});

test('an existing identity or email is sent to sign-in without a session', async () => {
	const { callback, statements } = await signup({ ok: false, code: 'ER_DUP_ENTRY', statement: 1 });
	assert.equal(callback.headers.location, '/app/sign-in?error=account_exists');
	assert.equal(statements.length, 2);
	assert.doesNotMatch(String(callback.headers['set-cookie']), /__Host-mono_session=[^;]/);
});

test('recovery with an unknown identity creates nothing and signs nobody in', async () => {
	const { callback, statements } = await signup({ ok: true, results: [{ rows: [] }] }, undefined, 'google', undefined, 'recover');
	assert.equal(callback.headers.location, '/app/sign-in?error=no_account');
	assert.deepEqual(statements.map((statement) => statement.params), [['google', 'g1']]);
	assert.doesNotMatch(String(callback.headers['set-cookie']), /__Host-mono_session=[^;]/);
});

test('recovery of a known identity gives only an enrollment session, found by provider identity and never by email', async () => {
	const { start, callback, statements } = await signup({ ok: true, results: [{ rows: [{ account_id: '7' }] }] }, undefined, 'google', undefined, 'recover');
	assert.match(String(start.headers['set-cookie']), /^__Host-mono_oauth=google\.recover\./);
	assert.equal(callback.headers.location, '/app/security');
	assert.deepEqual(statements.map((statement) => statement.params.slice(1)), [['g1'], ['7', 'enroll']]);
	assert.match(String(statements[0]?.sql), /FROM identities WHERE provider = \? AND subject = \?$/);
});

test('signup start is rate-limited per client', async () => {
	const app = buildApp(TEST_CONFIG, async () => ({ ok: true, results: [] }), { write() {} });
	const codes = [];
	for (let i = 0; i < 11; i++) codes.push((await app.inject({ url: '/api/auth/oauth/github/start' })).statusCode);
	assert.deepEqual([codes[9], codes[10]], [302, 429]);
});
