import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { PRICING, reportPrice } from '../src/pricing.ts';
import { fakeDb, TEST_CONFIG } from './helpers.ts';

const AUTH = { authorization: `Bearer ${'a'.repeat(43)}` };

test('price = max(minimum, ceil(((sources + 1 search) × request cost + LLM budget) × (1 + markup) × credits per dollar))', () => {
	assert.equal(reportPrice(1), 50);
	const saved = { ...PRICING };
	Object.assign(PRICING, { llmBudgetUsd: 0.06, minCredits: 0 });
	assert.equal(reportPrice(10), 14); // ceil((11 × 0.004 + 0.06) × 1.3 × 100) = ceil(13.52); without the search it would be 13
	assert.equal(reportPrice(10), Math.ceil((11 * 0.004 + 0.06) * 1.3 * 100));
	Object.assign(PRICING, saved);
});

test('a quote needs an account and 1-10 distinct https sources with a query', async () => {
	const { db } = fakeDb([{ account_id: '7', auth_time: '2026-01-01 00:00:00' }]);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const quote = (payload: object, headers: Record<string, string> = AUTH) => app.inject({ method: 'POST', url: '/api/reports/quote', headers, payload });
	const urls = Array.from({ length: 10 }, (_, index) => `https://source${index}.test/data`);
	assert.equal((await quote({ query: 'q', urls }, {})).statusCode, 401);
	assert.deepEqual((await quote({ query: 'q', urls })).json(), { price: reportPrice(10) });
	for (const bad of [{ query: 'q', urls: [] }, { query: 'q', urls: [...urls, 'https://eleven.test'] }, { query: 'q', urls: ['http://plain.test'] }, { query: 'q', urls: ['https://a.test', 'https://a.test'] }, { query: '', urls }]) {
		assert.equal((await quote(bad)).statusCode, 400, JSON.stringify(bad).slice(0, 80));
	}
});

test('reports are listed newest first without body, and read in full only by their own account', async () => {
	const ROW = { id: '12', query: 'ice cream Oslo', sources: ['https://a.test'], price: '50', status: 'done', body: 'Report text', created_at: '2026-01-02 00:00:00' };
	const statements: { sql: string; params: unknown[] }[] = [];
	const app = buildApp(TEST_CONFIG, async (batch) => {
		statements.push(...batch);
		const [{ sql, params }] = batch as [{ sql: string; params: unknown[] }];
		if (sql.includes('FROM access_tokens')) return { ok: true, results: [{ rows: [{ account_id: '7', auth_time: '2026-01-01 00:00:00' }] }] };
		return { ok: true, results: [{ rows: params[0] === '12' && params[1] !== '7' ? [] : [ROW] }] };
	}, { write() {} });
	assert.deepEqual((await app.inject({ url: '/api/reports', headers: AUTH })).json(), [{ id: '12', query: 'ice cream Oslo', price: 50, status: 'done', createdAt: '2026-01-02T00:00:00Z' }]);
	assert.match(String(statements.at(-1)?.sql), /WHERE account_id = \? ORDER BY id DESC$/);
	assert.deepEqual((await app.inject({ url: '/api/reports/12', headers: AUTH })).json(), { id: '12', query: 'ice cream Oslo', sources: ['https://a.test'], price: 50, status: 'done', body: 'Report text', createdAt: '2026-01-02T00:00:00Z' });
	assert.deepEqual(statements.at(-1)?.params, ['12', '7']);
	assert.equal((await app.inject({ url: '/api/reports/12' })).statusCode, 401);
	assert.equal((await app.inject({ url: '/api/reports/x', headers: AUTH })).statusCode, 400);
});
