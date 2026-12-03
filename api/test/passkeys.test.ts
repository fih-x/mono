import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Statement } from '../src/db.ts';
import { TEST_CONFIG } from './helpers.ts';

const NOW = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const HEADERS = { origin: TEST_CONFIG.publicOrigin, cookie: '__Host-mono_session=t' };

// A database with one account ('7') whose session was created at `sessionCreated`; challenges are single use.
function passkeyApp(sessionCreated: string) {
	const statements: Statement[] = [];
	const challenges = new Set<unknown>();
	const lines: string[] = [];
	const db: Db = async (batch) => {
		statements.push(...batch);
		const [{ sql, params }] = batch as [Statement];
		if (sql.startsWith('INSERT INTO webauthn_challenges')) challenges.add(params[0]);
		const consumed = sql.startsWith('DELETE FROM webauthn_challenges') && params[1] === '7' && challenges.delete(params[0]);
		const rows = sql.includes('FROM sessions') ? [{ account_id: '7', created_at: sessionCreated }] : sql.includes('FROM accounts') ? [{ email: 'a@x.test' }] : [];
		return { ok: true, results: [{ rows, affectedRows: consumed || sql.startsWith('INSERT') ? 1 : 0 }] };
	};
	const app = buildApp(TEST_CONFIG, db, { write: (line) => lines.push(line) });
	const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: HEADERS, payload });
	return { post, statements, lines };
}

test('registration options require user verification and bind the challenge to the session account', async () => {
	const { post, statements } = passkeyApp(NOW());
	const options = (await post('/api/auth/passkeys/register/options')).json();
	assert.deepEqual([options.rp.id, options.authenticatorSelection.residentKey, options.authenticatorSelection.userVerification], ['mono.test', 'required', 'required']);
	const insert = statements.find((statement) => statement.sql.startsWith('INSERT INTO webauthn_challenges'));
	assert.deepEqual(insert?.params, [options.challenge, '7']);
});

test('registration needs a session created in the last 10 minutes', async () => {
	const { post, statements } = passkeyApp('2026-01-01 00:00:00');
	assert.equal((await post('/api/auth/passkeys/register/options')).statusCode, 403);
	assert.ok(statements.every((statement) => statement.sql.startsWith('SELECT')));
});
