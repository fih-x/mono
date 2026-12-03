import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Statement } from '../src/db.ts';
import { softAuthenticator } from './authenticator.ts';
import { TEST_CONFIG } from './helpers.ts';

const NOW = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const HEADERS = { origin: TEST_CONFIG.publicOrigin, cookie: '__Host-mono_session=t' };

// A database whose session belongs to `session.account` and was created at `sessionCreated`. Challenges honour the
// account binding and expiry clauses only when the SQL contains them; `clock.seconds` stands in for NOW().
function passkeyApp(sessionCreated: string) {
	const statements: Statement[] = [];
	const session = { account: '7' };
	const clock = { seconds: 0 };
	const challenges = new Map<unknown, { account: unknown; expires: number }>();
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
		const rows = sql.includes('FROM sessions') ? [{ account_id: session.account, created_at: sessionCreated }] : sql.includes('FROM accounts') ? [{ email: 'a@x.test' }] : [];
		return { ok: true, results: [{ rows, affectedRows: consumed || sql.startsWith('INSERT') ? 1 : 0 }] };
	};
	const app = buildApp(TEST_CONFIG, db, { write: (line) => lines.push(line) });
	const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: HEADERS, payload });
	return { post, statements, lines, session, clock };
}

test('registration options require user verification and bind the challenge to the session account', async () => {
	const { post, statements } = passkeyApp(NOW());
	const options = (await post('/api/auth/passkeys/register/options')).json();
	assert.deepEqual([options.rp.id, options.authenticatorSelection.residentKey, options.authenticatorSelection.userVerification], ['mono.test', 'required', 'required']);
	const insert = statements.find((statement) => statement.sql.startsWith('INSERT INTO webauthn_challenges'));
	assert.deepEqual(insert?.params, [options.challenge, '7']);
});

test('a fresh session registers a software passkey once; replaying, forging or skipping user verification fails and logs no credential', async () => {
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
	assert.equal((await post('/api/auth/passkeys/register/verify', { response: forgedResponse })).statusCode, 500);
	const unverified = authenticator.register((await post('/api/auth/passkeys/register/options')).json().challenge, 0x41);
	assert.equal((await post('/api/auth/passkeys/register/verify', { response: unverified })).statusCode, 500);
	for (const secret of [authenticator.id, forged.id, 'evil.test']) assert.ok(!lines.join('').includes(secret), secret);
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
