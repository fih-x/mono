import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Outcome, Row, Statement } from '../src/db.ts';
import { TEST_CONFIG } from './helpers.ts';

const GOOGLE_USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';

// Runs a Google start, then the provider redirect back to `callbackProvider`'s callback with the given state (or `query`).
// The identity lookup answers `identities`; the account+identity insert answers `insert`; sessions are kept and read back.
async function signup(insert: Outcome, state?: string, callbackProvider = 'google', query?: string, identities: Row[] = [], startQuery = '') {
	const statements: Statement[] = [];
	const sessions = new Map<unknown, Row>();
	const lines: string[] = [];
	const db: Db = async (batch) => {
		statements.push(...batch);
		const [{ sql, params }] = batch as [Statement];
		if (sql.startsWith('INSERT INTO accounts')) return insert;
		if (sql.startsWith('INSERT INTO sessions')) sessions.set(params[0], { account_id: params[1] ?? null, created_at: '2026-01-01 00:00:00' });
		const session = sql.includes('FROM sessions') ? sessions.get(params[0]) : undefined;
		return { ok: true, results: [{ rows: sql.includes('FROM identities') ? identities : session === undefined ? [] : [session], affectedRows: 1 }] };
	};
	mock.method(globalThis, 'fetch', async (url: string) => Response.json(url === GOOGLE_USERINFO ? { sub: 'g1', email: 'a@x.test', email_verified: true } : { access_token: 'provider-token' }));
	const app = buildApp(TEST_CONFIG, db, { write: (line) => lines.push(line) });
	const start = await app.inject({ url: `/api/auth/oauth/google/start${startQuery}` });
	const flow = String(start.headers['set-cookie']).split(';')[0] ?? '';
	const flowState = state ?? new URL(String(start.headers.location)).searchParams.get('state');
	const callback = await app.inject({ url: `/api/auth/oauth/${callbackProvider}/callback?${query ?? `code=CODE_SENTINEL&state=${flowState}`}`, headers: { cookie: flow } });
	return { app, start, callback, statements, log: lines.join('') };
}

const CREATED: Outcome = { ok: true, results: [{ affectedRows: 1, insertId: '7' }, { affectedRows: 1, insertId: '0' }] };

test('callback with a state other than the flow cookie creates nothing', async () => {
	const { callback, statements } = await signup(CREATED, 'x'.repeat(43));
	assert.equal(callback.statusCode, 400);
	assert.equal(statements.length, 0);
});

test('a provider error callback clears the flow cookie and goes to sign-in', async () => {
	const { callback, statements } = await signup(CREATED, undefined, 'google', 'error=access_denied');
	assert.equal(callback.headers.location, '/app/sign-in?error=provider_error');
	assert.match(String(callback.headers['set-cookie']), /^__Host-oauth=;.*Expires=Thu, 01 Jan 1970/);
	assert.equal(statements.length, 0);
});

test('an unknown identity signs up: account, identity and a session, then /app/; nothing secret is logged', async () => {
	const { start, callback, statements, log } = await signup(CREATED);
	assert.match(String(start.headers['set-cookie']), /^__Host-oauth=google\.[\w-]{43}\.[\w-]{43}\.; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
	assert.equal(callback.headers.location, '/app/');
	assert.deepEqual(statements.map((statement) => statement.params.slice(1)), [['g1'], [], ['g1'], ['7']]);
	assert.match(String(callback.headers['set-cookie']), /__Host-session=[\w-]{43}; Max-Age=604800;/);
	for (const secret of ['CODE_SENTINEL', 'a@x.test', 'provider-token', '__Host-oauth=']) assert.ok(!log.includes(secret), secret);
});

test('a known identity logs in with a session and creates nothing, matched by provider and subject only', async () => {
	const { callback, statements } = await signup(CREATED, undefined, 'google', undefined, [{ account_id: '7' }]);
	assert.equal(callback.headers.location, '/app/');
	assert.match(String(statements[0]?.sql), /FROM identities WHERE provider = \? AND subject = \?$/);
	assert.deepEqual(statements.map((statement) => statement.params.slice(1)), [['g1'], ['7']]);
});

test('after a provider login, authorize issues a code for the account', async () => {
	const { app, callback } = await signup(CREATED, undefined, 'google', undefined, [{ account_id: '7' }]);
	const cookie = String(callback.headers['set-cookie']).match(/__Host-session=[\w-]{43}/)?.[0] ?? '';
	const query = new URLSearchParams({ response_type: 'code', client_id: 'front', redirect_uri: `${TEST_CONFIG.publicOrigin}/app/callback`, code_challenge: 'c'.repeat(43), code_challenge_method: 'S256', state: 's' });
	const location = new URL(String((await app.inject({ url: `/api/oauth/authorize?${query}`, headers: { cookie } })).headers.location));
	assert.equal(`${location.origin}${location.pathname}`, `${TEST_CONFIG.publicOrigin}/app/callback`);
	assert.match(String(location.searchParams.get('code')), /^[\w-]{43}$/);
});

test('signing in from a page returns there: the interrupted authorize request rides in the flow cookie, then authorize runs again', async () => {
	for (const page of ['/app/region', '/app/globe']) {
		const request = new URLSearchParams({ response_type: 'code', client_id: 'front', redirect_uri: `${TEST_CONFIG.publicOrigin}${page}`, code_challenge: 'c'.repeat(43), code_challenge_method: 'S256', state: 's1' });
		const { app, callback } = await signup(CREATED, undefined, 'google', undefined, [{ account_id: '7' }], `?${request}&prompt=login&next=https://evil.test`);
		assert.equal(callback.headers.location, `/api/oauth/authorize?${request}`);
		const cookie = String(callback.headers['set-cookie']).match(/__Host-session=[\w-]{43}/)?.[0] ?? '';
		const location = new URL(String((await app.inject({ url: String(callback.headers.location), headers: { cookie } })).headers.location));
		assert.deepEqual([`${location.origin}${location.pathname}`, location.searchParams.get('state')], [`${TEST_CONFIG.publicOrigin}${page}`, 's1']);
		assert.match(String(location.searchParams.get('code')), /^[\w-]{43}$/);
		mock.restoreAll();
	}
	const { callback } = await signup(CREATED, undefined, 'google', undefined, [{ account_id: '7' }], `?state=${'s'.repeat(512)}&code_challenge=${'c'.repeat(512)}&redirect_uri=${'r'.repeat(512)}`);
	assert.equal(callback.headers.location, '/app/');
	mock.restoreAll();
});

test('an email already used by another identity is sent to sign-in without a session', async () => {
	const { callback, statements } = await signup({ ok: false, code: 'ER_DUP_ENTRY', statement: 0 });
	assert.equal(callback.headers.location, '/app/sign-in?error=account_exists');
	assert.equal(statements.length, 3);
	assert.doesNotMatch(String(callback.headers['set-cookie']), /__Host-session=[^;]/);
});

test('signup start is rate-limited per client', async () => {
	const app = buildApp(TEST_CONFIG, async () => ({ ok: true, results: [] }), { write() {} });
	const codes = [];
	for (let i = 0; i < 11; i++) codes.push((await app.inject({ url: '/api/auth/oauth/google/start' })).statusCode);
	assert.deepEqual([codes[9], codes[10]], [302, 429]);
});

test('behind the configured proxy (here back\'s fixed compose address) each client address gets its own rate-limit bucket; any other peer, even on the same subnet, cannot pick one', async () => {
	const app = buildApp({ ...TEST_CONFIG, trustProxy: '10.0.0.20' }, async () => ({ ok: true, results: [] }), { write() {} });
	const start = (forwardedFor: string, remoteAddress = '10.0.0.20') => app.inject({ url: '/api/auth/oauth/google/start', remoteAddress, headers: { 'x-forwarded-for': forwardedFor } });
	for (let i = 0; i < 10; i++) assert.equal((await start('203.0.113.1')).statusCode, 302);
	assert.equal((await start('203.0.113.1')).statusCode, 429);
	assert.equal((await start('203.0.113.2')).statusCode, 302);
	for (let i = 0; i < 10; i++) await start(`198.51.100.${i}`, '10.0.0.5');
	assert.equal((await start('198.51.100.99', '10.0.0.5')).statusCode, 429);
});
