import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { fakeDb, TEST_CONFIG } from './helpers.ts';

test('logs never contain the query string, also for unknown paths', async () => {
	const lines: string[] = [];
	const app = buildApp(TEST_CONFIG, fakeDb().db, { write: (line) => lines.push(line) });
	for (const url of ['/api/account?token=SENTINEL', '/nope?token=SENTINEL', '/%E0%A4%A?token=SENTINEL']) await app.inject({ method: 'GET', url });
	assert.ok(lines.length > 0);
	assert.ok(!lines.join('').includes('SENTINEL'), lines.join(''));
});
