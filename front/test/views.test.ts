import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadView } from '../src/views.ts';

const REQUESTS: string[] = [];
Object.assign(globalThis, { fetch: async (url: string) => (REQUESTS.push(url), Response.json([])) });

test('the account view reloads credits on every entry, also after search, which loads nothing', () => {
	const balances = () => REQUESTS.filter((url) => url === '/api/credits/balance').length;
	loadView('');
	loadView('');
	assert.equal(balances(), 1);
	assert.equal(loadView('#search').name, 'search');
	loadView('');
	assert.equal(balances(), 2);
	loadView('#reports');
	assert.equal(loadView('#credits').name, 'account');
	assert.equal(balances(), 3);
});
