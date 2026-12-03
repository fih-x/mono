import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ByteCache } from '../src/byte-cache.ts';

const entry = (size: number) => ({ body: new Uint8Array(size) });

test('the cache evicts least recently used entries until its bytes fit the budget', () => {
	const cache = new ByteCache(10);
	cache.set('a', entry(5));
	cache.set('b', entry(5));
	assert.equal(cache.get('a')?.body.length, 5);
	cache.set('c', entry(5));
	cache.set('c', entry(5));
	assert.deepEqual([[...cache.entries.keys()], cache.bytes], [['a', 'c'], 10]);
	cache.set('d', entry(11));
	assert.deepEqual([[...cache.entries.keys()], cache.bytes], [[], 0]);
	assert.equal(cache.get('a'), undefined);
});
