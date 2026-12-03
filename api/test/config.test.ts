import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';

// Any readable file stands in for the secret files.
const FILE = fileURLToPath(new URL('fixtures/creem-checkout-completed.json', import.meta.url));
const SECRET_FILES = ['DATABASE_TOKEN_FILE', 'GOOGLE_CLIENT_ID_FILE', 'GOOGLE_CLIENT_SECRET_FILE', 'CREEM_WEBHOOK_SECRET_FILE', 'CREEM_API_KEY_FILE', 'ANTHROPIC_API_KEY_FILE', 'KEENABLE_API_KEY_FILE'];
const ENV = { ...Object.fromEntries(SECRET_FILES.map((name) => [name, FILE])), API_PORT: '3100', PUBLIC_ORIGIN: 'https://example.test', TRUST_PROXY: '127.0.0.1', DATABASE_URL: 'http://database.test', CREEM_PRODUCTS: '{"prod_pack":100}', CREEM_API_BASE: 'https://test-api.creem.io', ANTHROPIC_MODEL: 'test-model' };

test('startup fails without CREEM_API_BASE or TRUST_PROXY', () => {
	assert.equal(loadConfig(ENV).apiBase, 'https://test-api.creem.io');
	assert.throws(() => loadConfig({ ...ENV, CREEM_API_BASE: undefined }), /CREEM_API_BASE is required/);
	assert.throws(() => loadConfig({ ...ENV, TRUST_PROXY: undefined }), /TRUST_PROXY is required/);
});
