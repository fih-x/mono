import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { rename } from '../src/actions.ts';

const PAGE = { status: 0 };

beforeEach(() => {
	Object.assign(globalThis, { fetch: async () => Response.json({ error: 'invalid_request' }, { status: PAGE.status }) });
});

test('a rejected rename keeps the shown name', async () => {
	PAGE.status = 400;
	const shown = { textContent: 'Old' } as Element;
	await rename('New', shown);
	assert.equal(shown.textContent, 'Old');
});
