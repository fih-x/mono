import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Param, Statement } from '../src/db.ts';
import { softAuthenticator } from './authenticator.ts';
import { TEST_CONFIG } from './helpers.ts';

const NOW = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const HEADERS = { origin: TEST_CONFIG.publicOrigin, cookie: '__Host-mono_session=t' };

// A database whose `scope` session belongs to `session.account`, was created at `sessionCreated` and can be consumed. Challenges honour the
// account binding and expiry clauses only when the SQL contains them; `clock.seconds` stands in for NOW().
function passkeyApp(sessionCreated: string, scope = 'full') {
	const statements: Statement[] = [];
	const session = { account: '7', live: true };
	const clock = { seconds: 0 };
	const challenges = new Map<unknown, { account: unknown; expires: number }>();
	const passkeys = new Map<unknown, Record<string, Param>>();
	const lines: string[] = [];
	const db: Db = async (batch) => {
		statements.push(...batch);
		const [{ sql, params }] = batch as [Statement];
		if (sql.startsWith('INSERT INTO webauthn_challenges')) challenges.set(params[0], { account: params[1] ?? null, expires: clock.seconds + Number(/INTERVAL (\d+) SECOND/.exec(sql)?.[1]) });
		const challenge = challenges.get(params[0]);
		const consumed = sql.startsWith('DELETE FROM webauthn_challenges') && challenge !== undefined
			&& (!sql.includes('account_id <=> ?') || challenge.account === params[1])
			&& (!sql.includes('expires_at > NOW()') || challenge.expires > clock.seconds)
			&& challenges.delete(params[0]);
		const ended = sql.startsWith('DELETE FROM sessions') && session.live && (!sql.includes("scope = 'enroll'") || scope === 'enroll') && !(session.live = false);
		if (sql.startsWith('INSERT INTO passkeys')) passkeys.set(params[0], { account_id: params[1] ?? null, public_key: params[2] ?? null, counter: params[3] ?? null });
		if (sql.startsWith('UPDATE passkeys')) Object.assign(passkeys.get(params[1]) ?? {}, { counter: params[0] });
		const passkey = sql.includes('FROM passkeys WHERE credential_id') ? passkeys.get(params[0]) : undefined;
		const rows = sql.includes('FROM sessions') ? (session.live ? [{ account_id: session.account, created_at: sessionCreated, scope }] : []) : sql.includes('FROM accounts') ? [{ email: 'a@x.test' }] : passkey ? [passkey] : [];
		return { ok: true, results: [{ rows, affectedRows: consumed || ended || sql.startsWith('INSERT') ? 1 : 0 }] };
	};
	const app = buildApp(TEST_CONFIG, db, { write: (line) => lines.push(line) });
	const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: HEADERS, payload });
	return { post, statements, lines, session, clock, passkeys };
}

test('registration options require user verification and bind the challenge to the session account', async () => {
	const { post, statements } = passkeyApp(NOW());
	const options = (await post('/api/auth/passkeys/register/options')).json();
	assert.deepEqual([options.rp.id, options.authenticatorSelection.residentKey, options.authenticatorSelection.userVerification], ['mono.test', 'required', 'required']);
	const insert = statements.find((statement) => statement.sql.startsWith('INSERT INTO webauthn_challenges'));
	assert.deepEqual(insert?.params, [options.challenge, '7']);
});

test('a fresh session registers a software passkey once; replaying, forging, malformed or unverified responses get 400 invalid_passkey and log no credential', async () => {
	const { post, statements, lines } = passkeyApp(NOW());
	const authenticator = softAuthenticator(TEST_CONFIG.publicOrigin);
	const options = (await post('/api/auth/passkeys/register/options')).json();
	assert.deepEqual([options.rp.id, options.authenticatorSelection.userVerification], ['mono.test', 'required']);
	const response = authenticator.register(options.challenge);
	assert.equal((await post('/api/auth/passkeys/register/verify', { response })).statusCode, 204);
	const insert = statements.find((statement) => statement.sql.startsWith('INSERT INTO passkeys'));
	assert.deepEqual([insert?.params[0], insert?.params[1], insert?.params[3]], [authenticator.id, '7', 0]);
	assert.equal((await post('/api/auth/passkeys/register/verify', { response })).statusCode, 400);
	const forged = softAuthenticator('https://evil.test');
	const forgedResponse = forged.register((await post('/api/auth/passkeys/register/options')).json().challenge);
	const unverified = authenticator.register((await post('/api/auth/passkeys/register/options')).json().challenge, 0x41);
	const malformed = authenticator.register((await post('/api/auth/passkeys/register/options')).json().challenge);
	malformed.response.attestationObject = 'AAAA';
	for (const bad of [forgedResponse, unverified, malformed]) {
		const result = await post('/api/auth/passkeys/register/verify', { response: bad });
		assert.deepEqual([result.statusCode, result.json()], [400, { error: 'invalid_passkey' }]);
	}
	for (const secret of [authenticator.id, forged.id, 'evil.test']) assert.ok(!lines.join('').includes(secret), secret);
});

test('an enrollment session of any age registers exactly one passkey, even concurrently, and is then gone', async () => {
	const { post, passkeys } = passkeyApp('2026-01-01 00:00:00', 'enroll');
	const [first, second] = [softAuthenticator(TEST_CONFIG.publicOrigin), softAuthenticator(TEST_CONFIG.publicOrigin)];
	const responses = [first.register((await post('/api/auth/passkeys/register/options')).json().challenge), second.register((await post('/api/auth/passkeys/register/options')).json().challenge)];
	const results = await Promise.all(responses.map((response) => post('/api/auth/passkeys/register/verify', { response })));
	assert.deepEqual(results.map((result) => result.statusCode).sort(), [204, 403]);
	assert.match(String(results.find((result) => result.statusCode === 204)?.headers['set-cookie']), /^__Host-mono_session=; Max-Age=0/);
	assert.equal(passkeys.size, 1);
	assert.equal((await post('/api/auth/passkeys/register/options')).statusCode, 403);
});

test('registration needs a session created in the last 10 minutes', async () => {
	const { post, statements } = passkeyApp('2026-01-01 00:00:00');
	for (const url of ['/api/auth/passkeys/register/options', '/api/auth/passkeys/register/verify']) {
		assert.equal((await post(url, { response: { response: { clientDataJSON: 'e30' } } })).statusCode, 403);
	}
	assert.ok(statements.every((statement) => statement.sql.startsWith('SELECT')));
});

test('a registration challenge verifies only for its account and only for 5 minutes', async () => {
	const { post, session, clock } = passkeyApp(NOW());
	const authenticator = softAuthenticator(TEST_CONFIG.publicOrigin);
	const forOther = authenticator.register((await post('/api/auth/passkeys/register/options')).json().challenge);
	session.account = '8';
	assert.equal((await post('/api/auth/passkeys/register/verify', { response: forOther })).statusCode, 400);
	const late = authenticator.register((await post('/api/auth/passkeys/register/options')).json().challenge);
	clock.seconds += 5 * 60;
	assert.equal((await post('/api/auth/passkeys/register/verify', { response: late })).statusCode, 400);
});

test('a registered passkey signs in once per challenge with user verification and returns to the authorization request', async () => {
	const { post, statements, lines, passkeys } = passkeyApp(NOW());
	const authenticator = softAuthenticator(TEST_CONFIG.publicOrigin);
	await post('/api/auth/passkeys/register/verify', { response: authenticator.register((await post('/api/auth/passkeys/register/options')).json().challenge) });
	const response = authenticator.authenticate((await post('/api/auth/passkeys/sign-in/options')).json().challenge);
	const signIn = await post('/api/auth/passkeys/sign-in/verify', { response, authorize: 'client_id=mono-front&state=a/b?c' });
	assert.deepEqual(signIn.json(), { redirect: '/api/oauth/authorize?client_id=mono-front&state=a%2Fb%3Fc' });
	assert.match(String(signIn.headers['set-cookie']), /^__Host-mono_session=/);
	assert.ok(statements.some((statement) => statement.sql.startsWith('INSERT INTO sessions') && statement.params[1] === '7' && statement.params[2] === 'full'));
	assert.equal(passkeys.get(authenticator.id)?.counter, 1);
	assert.equal((await post('/api/auth/passkeys/sign-in/verify', { response, authorize: 'x=1' })).statusCode, 400);
	// Another key claiming this credential, with a higher counter so only its signature can fail.
	const other = softAuthenticator(TEST_CONFIG.publicOrigin);
	other.authenticate('');
	const impostor = other.authenticate((await post('/api/auth/passkeys/sign-in/options')).json().challenge, authenticator.id);
	const refused = await post('/api/auth/passkeys/sign-in/verify', { response: impostor, authorize: 'x=1' });
	assert.deepEqual([refused.statusCode, refused.headers['set-cookie']], [400, undefined]);
	const unverified = authenticator.authenticate((await post('/api/auth/passkeys/sign-in/options')).json().challenge, authenticator.id, 0x01);
	const malformed = authenticator.authenticate((await post('/api/auth/passkeys/sign-in/options')).json().challenge);
	malformed.response.signature = 'AAAA';
	for (const bad of [unverified, malformed]) {
		const result = await post('/api/auth/passkeys/sign-in/verify', { response: bad, authorize: 'x=1' });
		assert.deepEqual([result.statusCode, result.json(), result.headers['set-cookie']], [400, { error: 'invalid_passkey' }, undefined]);
	}
	assert.ok(!lines.join('').includes(authenticator.id));
});

test('a registration challenge cannot be used to sign in', async () => {
	const { post } = passkeyApp(NOW());
	const authenticator = softAuthenticator(TEST_CONFIG.publicOrigin);
	await post('/api/auth/passkeys/register/verify', { response: authenticator.register((await post('/api/auth/passkeys/register/options')).json().challenge) });
	const registrationChallenge = (await post('/api/auth/passkeys/register/options')).json().challenge;
	assert.equal((await post('/api/auth/passkeys/sign-in/verify', { response: authenticator.authenticate(registrationChallenge), authorize: 'x=1' })).statusCode, 400);
});
