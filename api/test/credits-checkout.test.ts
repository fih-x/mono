import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { fakeDb, TEST_CONFIG } from './helpers.ts';

const AUTH = { authorization: `Bearer ${'a'.repeat(43)}` };

test('checkout is created only for the caller account and a configured product', async () => {
	const { db } = fakeDb([{ account_id: '7', auth_time: '2026-01-01 00:00:00' }]);
	const app = buildApp({ ...TEST_CONFIG, products: new Map([['prod_pack', 100]]) }, db, { write() {} });
	const bodies: unknown[] = [];
	mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
		bodies.push({ url, body: JSON.parse(String(init.body)) });
		return Response.json({ checkout_url: 'https://checkout.creem.test/ch_1' });
	});
	const checkout = (payload: object, headers: Record<string, string> = AUTH) => app.inject({ method: 'POST', url: '/api/credits/checkout', headers, payload });
	assert.equal((await checkout({ product_id: 'prod_pack' }, {})).statusCode, 401);
	assert.equal((await checkout({ product_id: 'prod_other' })).statusCode, 400);
	assert.equal(bodies.length, 0);
	const response = await checkout({ product_id: 'prod_pack', account_id: '8', metadata: { account_id: '8' } });
	assert.deepEqual(response.json(), { checkout_url: 'https://checkout.creem.test/ch_1' });
	assert.deepEqual(bodies, [{ url: 'https://creem.test/v1/checkouts', body: { product_id: 'prod_pack', success_url: 'https://example.test/app/', metadata: { account_id: '7' } } }]);
});
