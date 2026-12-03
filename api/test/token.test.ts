import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Statement } from '../src/db.ts';
import { hashToken } from '../src/session.ts';
import { TEST_CONFIG } from './helpers.ts';

const CODE = 'k'.repeat(43);
const VERIFIER = 'v'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const CALLBACK = `${TEST_CONFIG.publicOrigin}/app/callback`;
const REGION = `${TEST_CONFIG.publicOrigin}/app/region`;
const FORM = { grant_type: 'authorization_code', code: CODE, redirect_uri: CALLBACK, client_id: 'front', code_verifier: VERIFIER };

// Models one code row and the tokens issued from it, applying each exchange batch atomically as MySQL would.
function codeDb(code: { live: boolean; used: boolean; redirectUri?: string } | undefined) {
	const statements: Statement[] = [];
	const tokens = new Set<unknown>();
	const db: Db = async (batch) => {
		statements.push(...batch);
		const results = batch.map(({ sql, params }) => {
			if (sql.startsWith('DELETE FROM access_tokens') && sql.includes('used_at IS NOT NULL') && code?.used === true) return { affectedRows: tokens.size, clear: true };
			if (sql.startsWith('INSERT INTO access_tokens') && sql.includes('used_at IS NULL AND expires_at > NOW() AND code_challenge = ?') && code?.live === true && !code.used && params[2] === CHALLENGE && params[3] === (code.redirectUri ?? CALLBACK)) return { affectedRows: tokens.add(params[0]).size };
			if (sql.startsWith('UPDATE oauth_codes') && code !== undefined && !code.used) return { affectedRows: Number((code.used = true)) };
			return { affectedRows: 0 };
		});
		if (results.some((result) => 'clear' in result)) tokens.clear();
		return { ok: true, results };
	};
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const exchange = (overrides: Record<string, string> = {}) => app.inject({ method: 'POST', url: '/api/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ ...FORM, ...overrides }).toString() });
	return { exchange, statements, tokens };
}

test('a matching verifier redeems the code for a bearer token stored only as its hash', async () => {
	const { exchange, statements, tokens } = codeDb({ live: true, used: false });
	const response = await exchange();
	const body = response.json();
	assert.equal(response.headers['cache-control'], 'no-store');
	assert.deepEqual({ ...body, access_token: undefined }, { access_token: undefined, token_type: 'Bearer', expires_in: 3600 });
	assert.deepEqual([...tokens], [hashToken(body.access_token)]);
	assert.deepEqual(statements[2]?.params, [hashToken(body.access_token), hashToken(CODE), CHALLENGE, CALLBACK]);
	assert.match(String(statements[2]?.sql), /used_at IS NULL AND expires_at > NOW\(\) AND code_challenge = \? AND redirect_uri = \?$/);
});

test('a wrong verifier, client or redirect_uri, or an unknown or expired code issues nothing', async () => {
	const cases = [
		[{ live: true, used: false }, { code_verifier: 'w'.repeat(43) }],
		[{ live: true, used: false }, { client_id: 'evil' }],
		[{ live: true, used: false }, { redirect_uri: 'https://evil.test/app/callback' }],
		[{ live: true, used: false }, { redirect_uri: `${TEST_CONFIG.publicOrigin}/app/globe` }],
		[undefined, {}],
		[{ live: false, used: false }, {}],
	] as const;
	for (const [code, overrides] of cases) {
		const { exchange, tokens } = codeDb(code === undefined ? undefined : { ...code });
		const response = await exchange(overrides);
		assert.deepEqual([response.statusCode, response.json(), tokens.size], [400, { error: 'invalid_grant' }, 0]);
	}
});

test('a replay racing the first redemption is refused and revokes the token, whichever lands first', async () => {
	const { exchange, tokens } = codeDb({ live: true, used: false });
	const codes = (await Promise.all([exchange(), exchange()])).map((response) => response.statusCode).sort();
	assert.deepEqual(codes, [200, 400]);
	assert.equal(tokens.size, 0);
});

test('a database error during the exchange surfaces as 500, never as a grant decision', async () => {
	const db: Db = async () => ({ ok: false, code: 'ER_LOCK_DEADLOCK', statement: 2 });
	const response = await buildApp(TEST_CONFIG, db, { write() {} }).inject({ method: 'POST', url: '/api/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(FORM).toString() });
	assert.equal(response.statusCode, 500);
});

test('a code redeems only with the redirect_uri it was issued for, the region page included', async () => {
	assert.equal((await codeDb({ live: true, used: false, redirectUri: REGION }).exchange({ redirect_uri: CALLBACK })).statusCode, 400);
	assert.equal((await codeDb({ live: true, used: false }).exchange({ redirect_uri: REGION })).statusCode, 400);
	assert.equal((await codeDb({ live: true, used: false, redirectUri: REGION }).exchange({ redirect_uri: REGION })).statusCode, 200);
	assert.equal((await codeDb({ live: true, used: false, redirectUri: REGION }).exchange({ redirect_uri: `${REGION}/` })).statusCode, 400);
});
