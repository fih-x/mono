import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { fakeDb, TEST_CONFIG } from './helpers.ts';

test('GET /api/health answers 200 ok', async () => {
	const response = await buildApp(TEST_CONFIG, fakeDb().db, { write() {} }).inject({ method: 'GET', url: '/api/health' });
	assert.equal(response.statusCode, 200);
	assert.deepEqual(response.json(), { ok: true });
});

test('logs never contain the query string, also for unknown paths', async () => {
	const lines: string[] = [];
	const app = buildApp(TEST_CONFIG, fakeDb().db, { write: (line) => lines.push(line) });
	for (const url of ['/api/health?token=SENTINEL', '/nope?token=SENTINEL', '/%E0%A4%A?token=SENTINEL']) await app.inject({ method: 'GET', url });
	assert.ok(lines.length > 0);
	assert.ok(!lines.join('').includes('SENTINEL'), lines.join(''));
});
