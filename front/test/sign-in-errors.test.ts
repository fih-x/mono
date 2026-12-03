import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signInError } from '../src/sign-in-errors.ts';

test('only known error codes get a message, inherited object keys do not', () => {
	assert.match(signInError('account_exists')!, /already exists/);
	for (const code of ['no_account', 'constructor', 'toString', '__proto__', null]) assert.equal(signInError(code), undefined, String(code));
});
