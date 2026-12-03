import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, SESSION } from '../src/api.ts';

const SENT: Headers[] = [];
const PAGE = { assigned: '' };
Object.assign(globalThis, {
	location: { origin: 'http://localhost:8020', assign: (url: string) => (PAGE.assigned = url) },
	sessionStorage: { setItem: () => {} },
	fetch: async (_url: string, init: RequestInit) => (SENT.push(new Headers(init.headers)), new Response(null, { status: 401 })),
});

test('requests carry the bearer token, and a 401 re-runs authorize', async () => {
	SESSION.token = 'expired';
	await assert.rejects(api('GET', '/api/account'));
	assert.equal(SENT[0]!.get('authorization'), 'Bearer expired');
	assert.match(PAGE.assigned, /^\/api\/oauth\/authorize\?/);
});
