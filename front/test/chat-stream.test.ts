import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { noticeFor, NOTICES, readChat, sendChat, startOpening } from '../src/chat-stream.ts';
import { ChatStatus } from '../src/components/Primitives.tsx';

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
	const answers = [new Response(stream()), new Response(null, { status: 402 }), new Response(null, { status: 503 })];
	const sent: unknown[] = [];
	Object.assign(globalThis, { fetch: async (_url: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), answers.shift()) });
	const texts: string[] = [];
	assert.deepEqual(await sendChat('/api/chat', 'Region: Bern\n\nhello', (text) => texts.push(text)), { accepted: true, stop: 'end_turn' });
	assert.deepEqual([texts, sent[0]], [['Hi'], { message: 'Region: Bern\n\nhello' }]);
	assert.deepEqual(await sendChat('/api/chat', 'x', () => {}), { accepted: false, stop: 'insufficient_credits' });
	assert.deepEqual(await sendChat('/api/chat', 'x', () => {}), { accepted: false, stop: 'error' });
});

// Bendik's case: /app/region?region=give+cookie%0D%0A, a message typed, and the send refused (no credits) or the reply failed.
test('a refused or failed send of the region page always ends in a visible notice, CR/LF region included', async () => {
	const region = new URLSearchParams('?region=give+cookie%0D%0A').get('region');
	const message = `Region: ${region}\n\nhello`;
	const failed = () => new ReadableStream({ start: (controller) => (controller.enqueue(new TextEncoder().encode('event: done\ndata: "error"\n\n')), controller.close()) });
	const answers = [new Response(null, { status: 402 }), new Response(failed())];
	const sent: unknown[] = [];
	Object.assign(globalThis, { fetch: async (_url: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), answers.shift()) });
	const refused = await sendChat('/api/chat', message, () => {});
	const broken = await sendChat('/api/chat', message, () => {});
	assert.deepEqual(sent, [{ message: 'Region: give cookie\r\n\n\nhello' }, { message: 'Region: give cookie\r\n\n\nhello' }]);
	assert.equal(noticeFor(refused.stop, false), NOTICES.get('insufficient_credits'));
	assert.equal(noticeFor(broken.stop, false), NOTICES.get('error'));
	assert.equal(renderToStaticMarkup(createElement(ChatStatus, { waiting: false, notice: noticeFor(refused.stop, false) })), `<p class="notice" role="alert">${NOTICES.get('insufficient_credits')}</p>`);
});

test('a reply that ends normally without any text still gets a notice; one with text gets none', () => {
	assert.equal(noticeFor('end_turn', false), NOTICES.get('error'));
	assert.equal(noticeFor('end_turn', true), undefined);
	assert.equal(noticeFor('max_tokens', true), NOTICES.get('max_tokens'));
});

test('while a reply has no text yet the region chat shows the spinner, not a notice', () => {
	assert.equal(renderToStaticMarkup(createElement(ChatStatus, { waiting: true, notice: undefined })), '<p class="waiting" role="status"><span class="spinner" aria-hidden="true"></span> Waiting for Claude…</p>');
	assert.equal(renderToStaticMarkup(createElement(ChatStatus, { waiting: false, notice: undefined })), '');
});

// Bendik's landing flow: the query typed on the landing page is the new conversation's first message once signed in.
test('the landing query is sent once as the first message: shown at once, the reply streams in, a refusal keeps it with its stop', async () => {
	const reply = () => new ReadableStream({ start: (controller) => (controller.enqueue(new TextEncoder().encode('data: "[{\\"type\\":\\"info\\",\\"msg\\":\\"Hi\\"}"\n\ndata: "]"\n\nevent: done\ndata: "end_turn"\n\n')), controller.close()) });
	const answers = [new Response(reply()), new Response(null, { status: 402 })];
	const sent: unknown[] = [];
	Object.assign(globalThis, { fetch: async (_url: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), answers.shift()) });
	const opening = startOpening('/api/chat', 'within 40 km of Zurich');
	assert.deepEqual(opening.turns, [{ role: 'user', text: 'within 40 km of Zurich' }, { role: 'assistant', text: '' }]);
	await new Promise<void>((done) => opening.listeners.add(() => opening.stop !== undefined && done()));
	assert.deepEqual([opening.turns, opening.stop, sent], [[{ role: 'user', text: 'within 40 km of Zurich' }, { role: 'assistant', text: '[{"type":"info","msg":"Hi"}]' }], 'end_turn', [{ message: 'within 40 km of Zurich' }]]);
	const refused = startOpening('/api/chat', 'within 40 km of Zurich');
	await new Promise<void>((done) => refused.listeners.add(() => refused.stop !== undefined && done()));
	assert.deepEqual([refused.turns, refused.stop], [[{ role: 'user', text: 'within 40 km of Zurich' }], 'insufficient_credits']);
});
