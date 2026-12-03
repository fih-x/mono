import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoChat } from '../src/demo-stream.ts';
import { DEMO_END, DEMO_REPLIES } from '../src/demo-replies.ts';

test('demo replies stream as api does, in send order, then the end notice; nothing is fetched', async () => {
	Object.assign(globalThis, { fetch: async () => { throw new Error('fetch called'); } });
	for (let send = 0; send < DEMO_REPLIES.length + 1; send += 1) {
		const pieces: string[] = [];
		assert.deepEqual(await demoChat('hello', (piece) => pieces.push(piece)), { accepted: true, stop: 'end_turn' });
		const expected = DEMO_REPLIES[send] ?? [DEMO_END];
		assert.equal(pieces.length, expected.length + 1);
		assert.deepEqual(JSON.parse(pieces.join('')), expected);
	}
});
