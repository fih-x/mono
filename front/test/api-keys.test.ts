import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiKey, loadApiKeys, revokeApiKey } from '../src/api-keys.ts';
import { SESSION } from '../src/api.ts';

const KEY = { id: '2', prefix: 'ak_bbbbbbb', createdAt: '2026-01-02T00:00:00Z' };
const SECRET = `ak_${'b'.repeat(43)}`;
const SENT: { method: string; url: string; authorization: string | null; body: unknown }[] = [];
const PAGE = { status: 0 };
Object.assign(globalThis, {
	fetch: async (url: string, init: RequestInit) => {
		SENT.push({ method: String(init.method), url, authorization: new Headers(init.headers).get('authorization'), body: init.body });
		if (init.method === 'GET') return Response.json([KEY]);
		return PAGE.status === 201 ? Response.json({ ...KEY, key: SECRET }, { status: 201 }) : new Response(null, { status: PAGE.status });
	},
});

test('keys load with the access token, and creating one returns its secret once', async () => {
	SESSION.token = 'access-token';
	assert.deepEqual(await loadApiKeys(), [KEY]);
	PAGE.status = 201;
	assert.deepEqual(await createApiKey(), { ...KEY, key: SECRET });
	assert.deepEqual(SENT.at(-1), { method: 'POST', url: '/api/account/api-keys', authorization: 'Bearer access-token', body: undefined });
	PAGE.status = 502;
	assert.equal(await createApiKey(), undefined);
});

test('revoking targets the key id and reports whether api revoked it', async () => {
	PAGE.status = 204;
	assert.equal(await revokeApiKey('2'), true);
	assert.deepEqual([SENT.at(-1)!.method, SENT.at(-1)!.url], ['DELETE', '/api/account/api-keys/2']);
	PAGE.status = 404;
	assert.equal(await revokeApiKey('3'), false);
	assert.equal(SENT.at(-1)!.url, '/api/account/api-keys/3');
});
