import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');

test('the built page keeps the product name token and the CTAs, and runs no script', () => {
	assert.ok(HTML.includes('<title>{{PRODUCT_NAME}}</title>'));
	for (const href of ['/app/sign-in', '/app/sign-up']) assert.ok(HTML.includes(`href="${href}"`), href);
	assert.doesNotMatch(HTML, /<script|\sstyle=|\son\w+=/i);
});
