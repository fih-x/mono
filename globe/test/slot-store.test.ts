import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SlotStore } from '../src/slot-store.ts';

// The records in slot order, one array per record.
const records = (store: SlotStore) => Array.from({ length: store.count }, (_, slot) => [...store.data.subarray(slot * store.stride, (slot + 1) * store.stride)]);

test('updates rewrite in place, removals swap the last record into the hole, and only changes are flushed', () => {
	const store = new SlotStore(2, 4);
	for (const id of ['a', 'b', 'c', 'd']) store.set(id, [id.charCodeAt(0), 0]);
	assert.deepEqual(store.flush(), { grown: true, offset: 0, values: new Float32Array([97, 0, 98, 0, 99, 0, 100, 0]) });
	assert.equal(store.flush(), undefined);
	store.set('b', [98, 1]);
	assert.deepEqual(store.flush(), { grown: false, offset: 2, values: new Float32Array([98, 1]) });
	store.delete('a');
	assert.deepEqual(records(store), [[100, 0], [98, 1], [99, 0]]);
	assert.deepEqual(store.flush(), { grown: false, offset: 0, values: new Float32Array([100, 0]) });
	store.delete('c');
	store.delete('missing');
	assert.deepEqual([records(store), store.flush()], [[[100, 0], [98, 1]], undefined]);
	store.set('d', [100, 2]);
	assert.deepEqual(records(store), [[100, 2], [98, 1]]);
});

test('a full store doubles its capacity, keeps its records, and flushes them all for a new GPU buffer', () => {
	const store = new SlotStore(1, 2);
	store.set('a', [1]);
	store.set('b', [2]);
	store.flush();
	store.set('c', [3]);
	assert.deepEqual([store.data.length, store.count], [4, 3]);
	assert.deepEqual(store.flush(), { grown: true, offset: 0, values: new Float32Array([1, 2, 3]) });
	store.set('b', [5]);
	assert.deepEqual(store.flush(), { grown: false, offset: 1, values: new Float32Array([5]) });
});
