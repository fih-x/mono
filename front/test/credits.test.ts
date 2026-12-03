import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderCredits } from '../src/credits.ts';

// Minimal DOM: elements record their text and children; buttons keep their click listener.
const element = () => ({ textContent: '', type: '', children: [] as unknown[], listeners: [] as (() => unknown)[], append(child: unknown) { this.children.push(child); }, addEventListener(_type: string, listener: () => unknown) { this.listeners.push(listener); } });
const ELEMENTS = { '#balance': element(), '#packs': element() };
const REQUESTS: { url: string; method: string; body: unknown }[] = [];
const ANSWERS: Record<string, unknown> = {
	'/api/credits/balance': { balance: '9007199254740993' },
	'/api/credits/products': [{ product_id: 'prod_pack', credits: 100 }],
	'/api/credits/checkout': { checkout_url: 'https://checkout.creem.test/ch_1' },
};
const PAGE = { assigned: '' };
Object.assign(globalThis, {
	document: { querySelector: (selector: keyof typeof ELEMENTS) => ELEMENTS[selector], createElement: element },
	location: { origin: 'http://localhost:8020', assign: (url: string) => (PAGE.assigned = url) },
	fetch: async (url: string, init: RequestInit) => (REQUESTS.push({ url, method: String(init.method), body: init.body && JSON.parse(String(init.body)) }), ANSWERS[url] === undefined ? Response.json({ error: 'unknown_product' }, { status: 400 }) : Response.json(ANSWERS[url])),
});

test('the balance renders as the exact decimal string', async () => {
	await renderCredits();
	assert.equal(ELEMENTS['#balance'].textContent, '9007199254740993');
	assert.equal(ELEMENTS['#packs'].children.length, 1);
});

test('clicking a pack checks it out and navigates to the returned checkout URL', async () => {
	const item = ELEMENTS['#packs'].children[0] as ReturnType<typeof element>;
	const button = item.children[0] as ReturnType<typeof element>;
	assert.equal(button.textContent, 'Buy 100 credits');
	await button.listeners[0]!();
	assert.deepEqual(REQUESTS.at(-1), { url: '/api/credits/checkout', method: 'POST', body: { product_id: 'prod_pack' } });
	assert.equal(PAGE.assigned, 'https://checkout.creem.test/ch_1');
});

test('a failed checkout does not navigate', async () => {
	PAGE.assigned = '';
	ANSWERS['/api/credits/checkout'] = undefined;
	const button = (ELEMENTS['#packs'].children[0] as ReturnType<typeof element>).children[0] as ReturnType<typeof element>;
	await assert.rejects(async () => button.listeners[0]!());
	assert.equal(PAGE.assigned, '');
});
