import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { buy, linkable, newOrder } from '../src/reports.ts';

const REPORT = { id: '1', query: 'q', sources: ['https://a.test'], price: 5, status: 'done', body: 'text', createdAt: '2026-01-01T00:00:00Z' };
const SENT: { key: string | null; body: unknown }[] = [];
const PAGE = { status: 0, answer: {} as unknown, assigned: '' };

beforeEach(() => {
	SENT.length = 0;
	PAGE.assigned = '';
	Object.assign(globalThis, {
		location: { origin: 'http://localhost:8020', assign: (url: string) => (PAGE.assigned = url) },
		fetch: async (_url: string, init: RequestInit) => (SENT.push({ key: new Headers(init.headers).get('idempotency-key'), body: JSON.parse(String(init.body)) }), Response.json(PAGE.answer, { status: PAGE.status })),
	});
});

test('retrying a confirmed order sends the same idempotency key; a new order gets a new one', async () => {
	const order = newOrder('q', ['https://a.test'], 5);
	Object.assign(PAGE, { status: 502, answer: { error: 'internal' } });
	assert.equal(await buy(order), undefined);
	Object.assign(PAGE, { status: 201, answer: REPORT });
	assert.deepEqual(await buy(order), REPORT);
	assert.deepEqual(SENT.map((sent) => sent.key), [order.key, order.key]);
	assert.notEqual(newOrder('q', ['https://a.test'], 5).key, order.key);
});

test('a price change returns the new price instead of a report', async () => {
	Object.assign(PAGE, { status: 409, answer: { error: 'price_changed', price: 7 } });
	assert.deepEqual(await buy(newOrder('q', ['https://a.test'], 5)), { priceChanged: 7 });
	assert.deepEqual(SENT[0]!.body, { query: 'q', urls: ['https://a.test'], price: 5 });
});

test('too few credits leaves for the credits section', async () => {
	Object.assign(PAGE, { status: 422, answer: { error: 'insufficient_credits' } });
	assert.equal(await buy(newOrder('q', ['https://a.test'], 5)), undefined);
	assert.equal(PAGE.assigned, '/app/#credits');
});

test('only https result URLs become links', () => {
	assert.equal(linkable('https://example.test/a'), true);
	for (const url of ['javascript:alert(1)', 'http://example.test/a', 'data:text/html,x', ' https://example.test']) assert.equal(linkable(url), false, url);
});
