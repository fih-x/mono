import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { historyMessages } from '../src/chat-stream.ts';
import { Answer, replyObjects } from '../src/components/Answer.tsx';
import { Thread } from '../src/components/Primitives.tsx';

const render = (text: string) => renderToStaticMarkup(createElement(Answer, { text }));
const INFO = { type: 'info', msg: 'Looking up coworking spaces in Zurich.' };
const QUESTION = { type: 'question', msg: 'What type of location are you looking for?' };
const CANDIDATES = {
	type: 'candidates_list',
	schema: ['Name', 'Latitude', 'Longitude', 'Source'],
	list: [
		{ Name: 'Example Cowork', Latitude: 47.3769, Longitude: 8.5417, Source: 'https://example.com/cowork' },
		{ Name: '<script>alert(1)</script>', Latitude: 47.1, Longitude: 8.2, Source: 'javascript:alert(1)' },
	],
};
// The pieces api streams for a reply: each a whole object, then the closing bracket.
const PIECES = [`[${JSON.stringify(INFO)}`, `,${JSON.stringify(CANDIDATES)}`, ']'];

test('info, question and a candidates table render from the streamed JSON reply, at every point of the stream', () => {
	assert.deepEqual(replyObjects(PIECES[0]!), [INFO]);
	assert.deepEqual(replyObjects(PIECES.slice(0, 2).join('')), [INFO, CANDIDATES]);
	const html = render(PIECES.join(''));
	assert.ok(html.startsWith('<p>Looking up coworking spaces in Zurich.</p><div class="table"><table><thead><tr><th>Name</th><th>Latitude</th><th>Longitude</th><th>Source</th></tr></thead>'), html);
	assert.ok(html.includes('<td>Example Cowork</td><td>47.3769</td><td>8.5417</td><td><a href="https://example.com/cowork" target="_blank" rel="noreferrer">https://example.com/cowork</a></td>'), html);
	assert.equal(render(JSON.stringify([QUESTION])), '<p class="question"><strong>Question:</strong> What type of location are you looking for?</p>');
});

test('a hostile candidate stays text: no javascript: link, no markup from a cell', () => {
	const html = render(JSON.stringify([CANDIDATES]));
	assert.ok(!html.includes('href="javascript:'), html);
	assert.ok(html.includes('<td>javascript:alert(1)</td>'), html);
	assert.ok(!html.includes('<script>'), html);
	assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), html);
});

test('unknown types show as plain text, globe objects as a note, and a reply in another shape falls back to Markdown', () => {
	assert.equal(render('[{"type":"weather","msg":"sunny"}]'), '<p class="mono">{&quot;type&quot;:&quot;weather&quot;,&quot;msg&quot;:&quot;sunny&quot;}</p>');
	assert.equal(render('[{"type":"heatmap","image":[[0,1]]},{"type":"fly_to","Latitude":1,"Longitude":2,"scale":"city"}]'), '<p class="small muted">Shown on the globe.</p><p class="small muted">Shown on the globe.</p>');
	assert.equal(render('**Bold** answer'), '<p><strong>Bold</strong> answer</p>');
	assert.equal(render('[]'), '');
});

test('the region page renders the kept conversation like the chat page: opening question, user turn, typed reply', () => {
	const stored = [{ role: 'assistant' as const, content: JSON.stringify([QUESTION]) }, { role: 'user' as const, content: 'cookies please' }, { role: 'assistant' as const, content: PIECES.join('') }];
	const html = renderToStaticMarkup(createElement(Thread, { messages: historyMessages(stored), files: [], onRemoveFile: () => {} }));
	assert.ok(html.startsWith('<div class="reply"><p class="question"><strong>Question:</strong> What type of location are you looking for?</p></div><p class="bubble">cookies please</p><div class="reply"><p>Looking up coworking spaces in Zurich.</p><div class="table">'), html);
});

test('map pins are counted on the globe note, singular for one place', () => {
	const pins = (n: number) => `[{"type":"map_pins","schema":["Name","Latitude","Longitude"],"list":[${Array.from({ length: n }, (_, k) => `{"Name":"P${k}","Latitude":47.3${k},"Longitude":8.5${k}}`).join(',')}]}]`;
	assert.equal(render(pins(1)), '<p class="small muted">1 place shown on the globe.</p>');
	assert.equal(render(pins(2)), '<p class="small muted">2 places shown on the globe.</p>');
});
