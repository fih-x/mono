import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { loadCreditsConfig } from '../src/credits/config.ts';

// Any readable file stands in for the secret files.
const FILE = fileURLToPath(new URL('fixtures/creem-checkout-completed.json', import.meta.url));
const ENV = { CREEM_WEBHOOK_SECRET_FILE: FILE, CREEM_API_KEY_FILE: FILE, CREEM_PRODUCTS: '{"prod_pack":100}', CREEM_API_BASE: 'https://test-api.creem.io' };

test('startup fails without CREEM_API_BASE', () => {
	assert.equal(loadCreditsConfig(ENV).apiBase, 'https://test-api.creem.io');
	assert.throws(() => loadCreditsConfig({ ...ENV, CREEM_API_BASE: undefined }), /CREEM_API_BASE is required/);
});
