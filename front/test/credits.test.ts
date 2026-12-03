import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkout, followPayment, PAID, SectionBoundary, loadCredits } from '../src/credits.ts';

const REQUESTS: { url: string; method: string; body: unknown }[] = [];
const ANSWERS: Record<string, unknown> = {
	'/api/credits/balance': { balance: '9007199254740993' },
	'/api/credits/products': [{ product_id: 'prod_pack', credits: 100 }],
	'/api/credits/checkout': { checkout_url: 'https://checkout.creem.test/ch_1' },
};
const PAGE = { assigned: '' };
Object.assign(globalThis, {
	location: { origin: 'http://localhost:8020', assign: (url: string) => (PAGE.assigned = url) },
	fetch: async (url: string, init: RequestInit) => (REQUESTS.push({ url, method: String(init.method), body: init.body && JSON.parse(String(init.body)) }), ANSWERS[url] === undefined ? Response.json({ error: 'internal' }, { status: 502 }) : Response.json(ANSWERS[url])),
});

test('the balance loads as the exact decimal string', async () => {
	assert.deepEqual(await loadCredits(), { balance: '9007199254740993', products: [{ product_id: 'prod_pack', credits: 100 }] });
});

test('a failing balance request rejects, so the error boundary hides the section instead of a blank balance', async () => {
	const balance = ANSWERS['/api/credits/balance'];
	ANSWERS['/api/credits/balance'] = undefined;
	await assert.rejects(loadCredits());
	ANSWERS['/api/credits/balance'] = balance;
});

test('a pack checkout sends the product and navigates to the returned checkout URL', async () => {
	await checkout('prod_pack');
	assert.deepEqual(REQUESTS.at(-1), { url: '/api/credits/checkout', method: 'POST', body: { product_id: 'prod_pack' } });
	assert.equal(PAGE.assigned, 'https://checkout.creem.test/ch_1');
});

test('a failed checkout (5xx) reports failure and does not navigate', async () => {
	PAGE.assigned = '';
	ANSWERS['/api/credits/checkout'] = undefined;
	assert.equal(await checkout('prod_pack'), false);
	assert.equal(PAGE.assigned, '');
});

test('a failed credits load renders nothing in place of the section', () => {
	const boundary = new SectionBoundary({ children: 'credits' });
	assert.equal(boundary.render(), 'credits');
	boundary.state = SectionBoundary.getDerivedStateFromError();
	assert.equal(boundary.render(), null);
});

test('back from a payment the balance is re-read until the webhook has credited it, and each read reaches the page', async () => {
	const [answers, seen, fetch] = [['0', '0', '100'], [] as (string | undefined)[], globalThis.fetch];
	globalThis.fetch = async () => Response.json({ balance: answers.shift() });
	PAID.listeners.add(() => seen.push(PAID.balance));
	await followPayment(3, 0);
	globalThis.fetch = fetch;
	assert.deepEqual(seen, ['0', '0', '100']);
});
