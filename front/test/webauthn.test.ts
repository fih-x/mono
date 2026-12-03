import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64url } from '../src/auth.ts';
import { bytes, creationOptions, requestOptions } from '../src/webauthn.ts';

test('base64url round-trips every byte value', () => {
	const all = Uint8Array.from({ length: 256 }, (_, value) => value);
	assert.doesNotMatch(base64url(all), /[+/=]/);
	assert.deepEqual(new Uint8Array(bytes(base64url(all))), all);
});

test('options carry the challenge, user id and excluded credential ids as bytes', () => {
	const json = { rp: { name: 'example' }, pubKeyCredParams: [], challenge: 'AQID', user: { id: 'BAU', name: 'a', displayName: '' }, excludeCredentials: [{ id: 'Bg', type: 'public-key' }] };
	const options = creationOptions(json);
	assert.deepEqual([options.challenge, options.user.id, options.excludeCredentials![0]!.id].map((buffer) => [...new Uint8Array(buffer as ArrayBuffer)]), [[1, 2, 3], [4, 5], [6]]);
	assert.deepEqual([...new Uint8Array(requestOptions({ challenge: 'AQID' }).challenge as ArrayBuffer)], [1, 2, 3]);
});
