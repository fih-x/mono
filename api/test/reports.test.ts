import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { PRICING, reportPrice } from '../src/pricing.ts';
import { fakeDb, TEST_CONFIG } from './helpers.ts';

const AUTH = { authorization: `Bearer ${'a'.repeat(43)}` };

test('price = max(minimum, ceil((pages × page cost + LLM budget) × (1 + markup) × credits per dollar))', () => {
	assert.equal(reportPrice(1), 50);
	const saved = { ...PRICING };
	Object.assign(PRICING, { llmBudgetUsd: 0.5 });
	assert.equal(reportPrice(10), Math.ceil((10 * 0.004 + 0.5) * 1.3 * 100));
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
