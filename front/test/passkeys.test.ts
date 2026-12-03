import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { enroll, registerPasskey, signInWithPasskey } from '../src/passkeys.ts';

const CREDENTIAL_JSON = { id: 'cred', type: 'public-key' };
const PAGE = { optionsStatus: 200, verifyStatus: 0, bodies: [] as unknown[], assigned: '', created: 0 };

beforeEach(() => {
	Object.assign(PAGE, { optionsStatus: 200, bodies: [], assigned: '', created: 0 });
	Object.assign(globalThis, {
		location: { assign: (url: string) => (PAGE.assigned = url) },
		PublicKeyCredential: { parseRequestOptionsFromJSON: (options: unknown) => options, parseCreationOptionsFromJSON: (options: unknown) => options },
		navigator: { credentials: { get: async () => ({ toJSON: () => CREDENTIAL_JSON }), create: async () => (PAGE.created++, { toJSON: () => CREDENTIAL_JSON }) } },
		fetch: async (url: string, init: RequestInit) => {
			PAGE.bodies.push(JSON.parse(init.body as string));
			if (url.endsWith('/options')) return Response.json({ challenge: 'c' }, { status: PAGE.optionsStatus });
			return new Response(PAGE.verifyStatus === 204 ? null : JSON.stringify({ redirect: '/api/oauth/authorize?client_id=mono-front' }), { status: PAGE.verifyStatus });
		},
	});
});

test('sign-in sends the passkey with the received authorize query and follows the redirect', async () => {
	PAGE.verifyStatus = 200;
	assert.equal(await signInWithPasskey('client_id=mono-front&state=s'), true);
	assert.deepEqual(PAGE.bodies[1], { response: CREDENTIAL_JSON, authorize: 'client_id=mono-front&state=s' });
	assert.equal(PAGE.assigned, '/api/oauth/authorize?client_id=mono-front');
});

test('a rejected passkey does not navigate', async () => {
	PAGE.verifyStatus = 500;
	assert.equal(await signInWithPasskey('client_id=mono-front'), false);
	assert.equal(PAGE.assigned, '');
});

test('registration sends the new credential and reports api status', async () => {
	PAGE.verifyStatus = 204;
	assert.equal(await registerPasskey(), 204);
	assert.deepEqual(PAGE.bodies[1], { response: CREDENTIAL_JSON });
});

test('a stale login session stops registration before the authenticator runs', async () => {
	PAGE.optionsStatus = 403;
	assert.equal(await registerPasskey(), 403);
	assert.equal(PAGE.created, 0);
});

test('enrolling: 204 leaves for /app/, 403 reveals the recover links instead of navigating', async () => {
	const recover = { hidden: true } as HTMLElement;
	const message = { textContent: '' } as Element;
	PAGE.verifyStatus = 204;
	await enroll(recover, message);
	assert.deepEqual([PAGE.assigned, recover.hidden], ['/app/', true]);
	Object.assign(PAGE, { assigned: '', optionsStatus: 403 });
	await enroll(recover, message);
	assert.deepEqual([PAGE.assigned, recover.hidden, message.textContent], ['', false, '']);
});
