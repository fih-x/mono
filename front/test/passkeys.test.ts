import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { signInWithPasskey } from '../src/passkeys.ts';

const CREDENTIAL_JSON = { id: 'cred', type: 'public-key' };
const PAGE = { verifyStatus: 0, bodies: [] as unknown[], assigned: '' };

beforeEach(() => {
	Object.assign(PAGE, { bodies: [], assigned: '' });
	Object.assign(globalThis, {
		location: { assign: (url: string) => (PAGE.assigned = url) },
		PublicKeyCredential: { parseRequestOptionsFromJSON: (options: unknown) => options },
		navigator: { credentials: { get: async () => ({ toJSON: () => CREDENTIAL_JSON }) } },
		fetch: async (url: string, init: RequestInit) => {
			PAGE.bodies.push(JSON.parse(init.body as string));
			if (url.endsWith('/options')) return Response.json({ challenge: 'c' });
			return Response.json({ redirect: '/api/oauth/authorize?client_id=mono-front' }, { status: PAGE.verifyStatus });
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
