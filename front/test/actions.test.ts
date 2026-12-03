import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { deleteAccount, rename } from '../src/actions.ts';

const PAGE = { confirmed: false, status: 0, requests: 0, assigned: '', contentType: '' as string | null };

beforeEach(() => {
	Object.assign(PAGE, { requests: 0, assigned: '' });
	Object.assign(globalThis, {
		confirm: () => PAGE.confirmed,
		location: { origin: 'http://localhost:8020', assign: (url: string) => (PAGE.assigned = url) },
		sessionStorage: { setItem: () => {} },
		fetch: async (_url: string, init: RequestInit) => (PAGE.requests++, (PAGE.contentType = new Headers(init.headers).get('content-type')), new Response(null, { status: PAGE.status })),
	});
});

test('a rejected rename keeps the shown name', async () => {
	PAGE.status = 400;
	const shown = { textContent: 'Old' } as Element;
	await rename('New', shown);
	assert.equal(shown.textContent, 'Old');
});

test('declining the confirmation sends nothing', async () => {
	Object.assign(PAGE, { confirmed: false, status: 204 });
	await deleteAccount();
	assert.deepEqual([PAGE.requests, PAGE.assigned], [0, '']);
});

test('a stale login re-authorizes with prompt=login and deletes nothing more', async () => {
	Object.assign(PAGE, { confirmed: true, status: 403 });
	await deleteAccount();
	assert.equal(PAGE.requests, 1);
	assert.equal(new URL(PAGE.assigned, 'http://localhost:8020').searchParams.get('prompt'), 'login');
});

test('a deleted account leaves for the landing page', async () => {
	Object.assign(PAGE, { confirmed: true, status: 204 });
	await deleteAccount();
	assert.deepEqual([PAGE.requests, PAGE.assigned], [1, '/']);
	assert.equal(PAGE.contentType, null);
});
