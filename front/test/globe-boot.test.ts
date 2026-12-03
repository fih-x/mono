import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { bootGlobe } from '../src/globe-boot.ts';

const STORE = new Map<string, string>();
const PAGE = { search: '', assigned: '', requests: 0 };

beforeEach(() => {
	Object.assign(PAGE, { assigned: '', requests: 0 });
	Object.assign(globalThis, {
		location: { origin: 'http://localhost:8020', pathname: '/app/globe', hash: '', get search() { return PAGE.search; }, assign: (url: string) => (PAGE.assigned = url) },
		sessionStorage: { getItem: (key: string) => STORE.get(key) ?? null, setItem: (key: string, value: string) => STORE.set(key, value), removeItem: (key: string) => STORE.delete(key) },
		history: { replaceState: () => {} },
		fetch: async () => (PAGE.requests++, Response.json({ access_token: 'token' })),
	});
});

test('without a code the globe never starts: the page goes to authorize with the globe as redirect', async () => {
	let started = false;
	PAGE.search = '';
	await bootGlobe(() => (started = true));
	assert.equal(started, false);
	assert.equal(new URL(PAGE.assigned, 'http://localhost:8020').searchParams.get('redirect_uri'), 'http://localhost:8020/app/globe');
	PAGE.search = '?code=c&state=forged';
	await assert.rejects(bootGlobe(() => (started = true)));
	assert.deepEqual([started, PAGE.requests], [false, 0]);
	PAGE.search = '';
	await bootGlobe(() => (started = true));
	PAGE.search = `?code=c&state=${new URL(PAGE.assigned, 'http://localhost:8020').searchParams.get('state')}`;
	await bootGlobe(() => (started = true));
	assert.deepEqual([started, PAGE.requests], [true, 1]);
});
