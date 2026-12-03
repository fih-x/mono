import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readChat } from '../src/chat-stream.ts';

test('reply text arrives in order across chunk boundaries, and done gives the stop reason', async () => {
	const chunks = ['data: "Hel', 'lo"\n\ndata: " wor', 'ld"\n\nevent: done\ndata: "end_turn"\n\n'];
	const body = new ReadableStream({ start: (controller) => (chunks.forEach((chunk) => controller.enqueue(new TextEncoder().encode(chunk))), controller.close()) });
	const texts: string[] = [];
	assert.equal(await readChat(body, (text) => texts.push(text)), 'end_turn');
	assert.deepEqual(texts, ['Hello', ' world']);
});

test('a stream that ends without done reports an error', async () => {
	const body = new ReadableStream({ start: (controller) => (controller.enqueue(new TextEncoder().encode('data: "Hi"\n\n')), controller.close()) });
	assert.equal(await readChat(body, () => {}), 'error');
});
