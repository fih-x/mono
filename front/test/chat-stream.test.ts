import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readChat, sendChat } from '../src/chat-stream.ts';
import { DEMO } from '../src/demo-stream.ts';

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

test('sendChat streams an accepted reply, and reports refusals (402 as too few credits) as not accepted', async () => {
	const stream = () => new ReadableStream({ start: (controller) => (controller.enqueue(new TextEncoder().encode('data: "Hi"\n\nevent: done\ndata: "end_turn"\n\n')), controller.close()) });
	DEMO.on = false;
	const answers = [new Response(stream()), new Response(null, { status: 402 }), new Response(null, { status: 503 })];
	const sent: unknown[] = [];
	Object.assign(globalThis, { fetch: async (_url: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), answers.shift()) });
	const texts: string[] = [];
	assert.deepEqual(await sendChat('Region: Bern\n\nhello', (text) => texts.push(text)), { accepted: true, stop: 'end_turn' });
	assert.deepEqual([texts, sent[0]], [['Hi'], { message: 'Region: Bern\n\nhello' }]);
	assert.deepEqual(await sendChat('x', () => {}), { accepted: false, stop: 'insufficient_credits' });
	assert.deepEqual(await sendChat('x', () => {}), { accepted: false, stop: 'error' });
});
