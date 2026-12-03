import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { Db, Param } from '../src/db.ts';
import { TEST_CONFIG } from './helpers.ts';

const SECRET = 'dummy_webhook_secret_for_tests';
const FIXTURE = readFileSync(new URL('fixtures/creem-checkout-completed.json', import.meta.url));
// HMAC-SHA256 of FIXTURE under SECRET, computed independently with openssl.
const FIXTURE_SIGNATURE = 'd6c066045950396cde44a3f338599b445572cb7f4a5cdd0c7839f8bcd5c8fdd9';

async function setup() {
	// Mimics the database: UNIQUE(kind, ref) on the ledger rejects a second insert for the same order.
	const balances = new Map<Param, number>();
	const refs = new Set<Param>();
	const db: Db = async ([ledger]) => {
		const [account, delta, ref] = ledger!.params;
		if (refs.has(ref!)) return { ok: false, code: 'ER_DUP_ENTRY', statement: 0 };
		refs.add(ref!);
		balances.set(account!, (balances.get(account!) ?? 0) + Number(delta));
		return { ok: true, results: [] };
	};
	const app = buildApp({ ...TEST_CONFIG, webhookSecret: SECRET, products: new Map([['prod_d1AY2Sadk9YAvLI0pj97f', 100]]) }, db, { write() {} });
	const post = async (payload: Buffer, headers: Record<string, string> = { 'creem-signature': sign(payload) }) =>
		(await app.inject({ method: 'POST', url: '/api/credits/webhook', payload, headers: { 'content-type': 'application/json', ...headers } })).statusCode;
	return { post, balances };
}

const sign = (body: Buffer) => createHmac('sha256', SECRET).update(body).digest('hex');
const withEvent = (edit: (event: any) => void) => {
	const event = JSON.parse(FIXTURE.toString());
	edit(event);
	return Buffer.from(JSON.stringify(event));
};

test('only a signature over the exact raw bytes is accepted', async () => {
	const { post, balances } = await setup();
	const flipped = Buffer.from(FIXTURE);
	flipped[FIXTURE.indexOf('paid')]! ^= 1;
	for (const body of [Buffer.from(JSON.stringify(JSON.parse(FIXTURE.toString()))), flipped]) assert.equal(await post(body, { 'creem-signature': FIXTURE_SIGNATURE }), 401);
	assert.equal(await post(FIXTURE, {}), 401);
	assert.equal(await post(FIXTURE, { 'creem-signature': FIXTURE_SIGNATURE.slice(2) }), 401);
	assert.equal(balances.size, 0);
	assert.equal(await post(FIXTURE, { 'creem-signature': FIXTURE_SIGNATURE }), 200);
	assert.deepEqual([...balances], [['1', 100]]);
});

test('an order is credited once across retries and manual resends', async () => {
	const { post, balances } = await setup();
	for (const body of [FIXTURE, FIXTURE, withEvent((event) => { event.id = 'evt_resent'; })]) assert.equal(await post(body), 200);
	assert.deepEqual([...balances], [['1', 100]]);
});

test('credits come only from the product config and signed units', async () => {
	const { post, balances } = await setup();
	for (const body of [
		withEvent((event) => { event.object.metadata.credits = 99999; event.object.units = 3; event.object.order.id = 'ord_a'; }),
		withEvent((event) => { event.object.order.product = 'prod_unknown'; event.object.order.id = 'ord_b'; }),
		withEvent((event) => { event.object.order.status = 'pending'; event.object.order.id = 'ord_c'; }),
		withEvent((event) => { event.eventType = 'refund.created'; }),
	]) assert.equal(await post(body), 200);
	assert.deepEqual([...balances], [['1', 300]]);
});

test('only whole positive units credit; missing, zero, negative or fractional units are acknowledged', async () => {
	const { post, balances } = await setup();
	for (const [id, units] of [['ord_missing', undefined], ['ord_zero', 0], ['ord_negative', -5], ['ord_fraction', 1.5]]) {
		assert.equal(await post(withEvent((event) => { event.object.units = units; event.object.order.id = id; })), 200, String(units));
	}
	assert.equal(balances.size, 0);
});

test('an order without our account id (a payment link or a dashboard order) is acknowledged and not credited', async () => {
	const { post, balances } = await setup();
	for (const [id, metadata] of [['ord_none', undefined], ['ord_null', null], ['ord_other', { custom_data: 'x' }], ['ord_number', { account_id: 7 }]] as const) {
		assert.equal(await post(withEvent((event) => { event.object.metadata = metadata; event.object.order.id = id; })), 200, id);
	}
	assert.equal(balances.size, 0);
});
