import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { hashToken } from '../src/session.ts';
import { fakeDb, TEST_CONFIG } from './helpers.ts';

const CALLBACK = `${TEST_CONFIG.publicOrigin}/app/callback`;
const QUERY = { response_type: 'code', client_id: 'front', redirect_uri: CALLBACK, code_challenge: 'c'.repeat(43), code_challenge_method: 'S256', state: 's1' };
const SESSION = { account_id: '7', created_at: '2026-01-01 00:00:00' };

async function authorize(query: Record<string, string>, rows = [SESSION]) {
	const { db, statements } = fakeDb(rows);
	const response = await buildApp(TEST_CONFIG, db, { write() {} }).inject({ url: `/api/oauth/authorize?${new URLSearchParams(query)}`, headers: { cookie: '__Host-session=t' } });
	return { response, statements, location: new URL(String(response.headers.location), TEST_CONFIG.publicOrigin) };
}

test('an unknown client or redirect_uri gets 400 and is never redirected to', async () => {
	for (const bad of [{ client_id: 'evil' }, { redirect_uri: 'https://evil.test/app/callback' }, { redirect_uri: `${CALLBACK}/x` }, { redirect_uri: `${TEST_CONFIG.publicOrigin}/app/globe/x` }, { redirect_uri: `${TEST_CONFIG.publicOrigin}/app/account` }]) {
		const { response } = await authorize({ ...QUERY, ...bad });
		assert.equal(response.statusCode, 400);
		assert.equal(response.headers.location, undefined);
	}
});

test('a request without an S256 challenge goes back to the client as invalid_request', async () => {
	const { location } = await authorize({ ...QUERY, code_challenge_method: 'plain' });
	assert.equal(location.href, `${CALLBACK}?error=invalid_request&state=s1`);
	const { state: _state, ...stateless } = QUERY;
	assert.equal((await authorize(stateless)).location.href, `${CALLBACK}?error=invalid_request`);
	const { response } = await authorize({ ...QUERY, state: '' });
	assert.deepEqual([response.statusCode, response.headers.location], [400, undefined]);
});

test('without a session, or with prompt=login, the user is sent to sign-in with the request', async () => {
	for (const [query, rows] of [[QUERY, []], [{ ...QUERY, prompt: 'login' }, [SESSION]]] as const) {
		const { location, statements } = await authorize(query, [...rows]);
		assert.equal(location.pathname, '/app/sign-in');
		assert.deepEqual(Object.fromEntries(location.searchParams), QUERY);
		assert.ok(statements.every((statement) => !statement.sql.startsWith('INSERT')));
	}
});

test('with a session, a code goes to the client and only its hash is stored, with the session auth time', async () => {
	const { response, location, statements } = await authorize(QUERY);
	assert.equal(response.headers['cache-control'], 'no-store');
	assert.equal(`${location.origin}${location.pathname}`, CALLBACK);
	assert.equal(location.searchParams.get('state'), 's1');
	const code = String(location.searchParams.get('code'));
	assert.deepEqual(statements[1]?.params, [hashToken(code), '7', CALLBACK, QUERY.code_challenge, SESSION.created_at]);
});

test('the region page is a second exact redirect URI: its code goes back to it and is stored with it', async () => {
	const REGION = `${CALLBACK.replace('/app/callback', '/app/region')}`;
	const { location, statements } = await authorize({ ...QUERY, redirect_uri: REGION });
	assert.equal(`${location.origin}${location.pathname}`, REGION);
	assert.equal(statements[1]?.params[2], REGION);
	for (const near of [`${REGION}/`, `${REGION}x`, REGION.toUpperCase(), `${REGION}?x=1`]) assert.equal((await authorize({ ...QUERY, redirect_uri: near })).response.statusCode, 400, near);
});

test('the globe page is the second registered redirect: its code goes back to it and is bound to it', async () => {
	const globe = `${TEST_CONFIG.publicOrigin}/app/globe`;
	const { location, statements } = await authorize({ ...QUERY, redirect_uri: globe });
	assert.equal(`${location.origin}${location.pathname}`, globe);
	assert.equal(statements[1]?.params[2], globe);
});
