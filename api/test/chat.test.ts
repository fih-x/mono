import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { buildApp } from '../src/app.ts';
import type { Db, Statement } from '../src/db.ts';
import { TEST_CONFIG } from './helpers.ts';

const AUTH = { authorization: `Bearer ${'a'.repeat(43)}` };
const HISTORY = [{ role: 'user', content: 'Earlier' }, { role: 'assistant', content: 'Reply' }];
const EVENTS = [
	{ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } },
	...[{ name: 'search_web_pages', input: { query: 'a' } }, { name: 'search_web_pages', input: { query: 'b' } }, { name: 'fetch_page_content', input: { urls: ['u1', 'u2', 'u3'] } }].flatMap(({ name, input }, index) => [
		{ type: 'content_block_start', index, content_block: { type: 'mcp_tool_use', id: `t${index}`, name, server_name: 'keenable', input: {} } },
		{ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
		{ type: 'content_block_stop', index },
	]),
	{ type: 'content_block_start', index: 3, content_block: { type: 'text', text: '' } },
	{ type: 'content_block_delta', index: 3, delta: { type: 'text_delta', text: '[{"type": "info", "msg": "Hi"}]' } },
	{ type: 'content_block_stop', index: 3 },
	{ type: 'content_block_start', index: 4, content_block: { type: 'text', text: '' } },
	{ type: 'content_block_delta', index: 4, delta: { type: 'text_delta', text: 'There.' } },
	{ type: 'content_block_stop', index: 4 },
	{ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 500 } },
	{ type: 'message_stop' },
];

// Answers the token lookup with account 7, the history read with HISTORY, and the credit hold with `held` rows.
function chatDb(held: number) {
	const statements: Statement[] = [];
	const db: Db = async (batch) => {
		statements.push(...batch);
		return {
			ok: true,
			results: batch.map(({ sql }) => ({
				rows: sql.includes('access_tokens') ? [{ account_id: '7', auth_time: '2026-01-01 00:00:00' }] : sql.includes('FROM chat_messages') ? HISTORY : [],
				affectedRows: sql.includes('balance - ?') ? held : 1,
			})),
		};
	};
	return { db, statements };
}

function claude(response: () => Response) {
	const requests: { authorization: string | null; body: { model: string; messages: unknown[]; mcp_servers: unknown[]; tools: unknown[] } }[] = [];
	mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
		requests.push({ authorization: new Headers(init.headers).get('authorization'), body: JSON.parse(String(init.body)) });
		return response();
	});
	return requests;
}

async function settled(statements: Statement[]) {
	while (!statements.some(({ sql }) => sql.includes('credit_ledger'))) await setImmediate();
	return statements.slice(-3);
}

test('chat needs an access token and enough credits for the hold', async (t) => {
	t.after(() => mock.restoreAll());
	const requests = claude(() => Response.json({}));
	const { db } = chatDb(0);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	assert.equal((await app.inject({ method: 'POST', url: '/api/chat', payload: { message: 'Hello' } })).statusCode, 401);
	const response = await app.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	assert.equal(response.statusCode, 402);
	assert.equal(requests.length, 0);
});

test('chat history starts with the opening question, then the stored turns', async (t) => {
	t.after(() => mock.restoreAll());
	const { db } = chatDb(0);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const response = await app.inject({ method: 'GET', url: '/api/chat', headers: AUTH });
	assert.equal(response.statusCode, 200);
	assert.deepEqual(response.json(), [{ role: 'assistant', content: '[{"type":"question","msg":"What type of location are you looking for?"}]' }, ...HISTORY]);
});

test('chat streams the reply after the stored history with Keenable, charges the tokens and Keenable calls used and stores the turn', async (t) => {
	t.after(() => mock.restoreAll());
	const requests = claude(() => new Response(EVENTS.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } }));
	const { db, statements } = chatDb(1);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const response = await app.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	// The first block is a JSON array, the second is not valid JSON and becomes an info object; together they stream as one array.
	assert.equal(response.body, `data: ${JSON.stringify('[{"type":"info","msg":"Hi"}')}\n\ndata: ${JSON.stringify(',{"type":"info","msg":"There."}')}\n\ndata: "]"\n\nevent: done\ndata: "end_turn"\n\n`);
	assert.equal(requests[0]?.authorization, 'Bearer anthropic-key');
	assert.deepEqual(requests[0]?.body.messages, [...HISTORY, { role: 'user', content: 'Hello' }]);
	assert.deepEqual(requests[0]?.body.mcp_servers, [{ type: 'url', url: 'https://api.keenable.ai/mcp', name: 'keenable', authorization_token: 'keenable-key' }]);
	assert.deepEqual(requests[0]?.body.tools, [{ type: 'mcp_toolset', mcp_server_name: 'keenable', default_config: { enabled: false }, configs: { search_web_pages: { enabled: true }, fetch_page_content: { enabled: true } } }]);
	// 1000 input and 500 output tokens are 0.035 credits, 2 searches and 3 fetched pages 2 more: rounded up to 3, so 17 of the 20 held come back.
	const [refund, ledger, turn] = await settled(statements);
	assert.deepEqual(refund?.params, [17, '7']);
	assert.deepEqual(ledger?.params.slice(0, 2), ['7', -3]);
	assert.deepEqual(turn?.params, ['7', 'Hello', '7', '[{"type":"info","msg":"Hi"},{"type":"info","msg":"There."}]']);
});

// The tool-use events and the closing events of EVENTS, with one text block carrying `text` in place of the two text blocks.
const textReply = (text: string) => [
	...EVENTS.slice(0, 10),
	{ type: 'content_block_start', index: 3, content_block: { type: 'text', text: '' } },
	{ type: 'content_block_delta', index: 3, delta: { type: 'text_delta', text } },
	{ type: 'content_block_stop', index: 3 },
	...EVENTS.slice(16),
];
const streamed = (events: unknown[]) => events.map((event) => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

test('a successful reply with no objects streams an empty array and stores no turn', async (t) => {
	t.after(() => mock.restoreAll());
	claude(() => new Response(streamed(textReply('[]')), { headers: { 'content-type': 'text/event-stream' } }));
	const { db, statements } = chatDb(1);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const response = await app.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	assert.equal(response.body, 'data: "[]"\n\nevent: done\ndata: "end_turn"\n\n');
	await settled(statements);
	assert.equal(statements.some(({ sql }) => sql.includes('INSERT INTO chat_messages')), false);
});

test('a parsed element that is not an object becomes an info object with its JSON text', async (t) => {
	t.after(() => mock.restoreAll());
	claude(() => new Response(streamed(textReply('[42, {"type": "info", "msg": "Hi"}]')), { headers: { 'content-type': 'text/event-stream' } }));
	const { db } = chatDb(1);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const response = await app.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	assert.equal(response.body, `data: ${JSON.stringify('[{"type":"info","msg":"42"}')}\n\ndata: ${JSON.stringify(',{"type":"info","msg":"Hi"}')}\n\ndata: "]"\n\nevent: done\ndata: "end_turn"\n\n`);
});

test('a reply that fails before any text refunds the whole hold and stores nothing', async (t) => {
	t.after(() => mock.restoreAll());
	claude(() => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'bad' } }, { status: 400 }));
	const { db, statements } = chatDb(1);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const response = await app.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	assert.equal(response.body, 'event: done\ndata: "error"\n\n');
	const [, refund, ledger] = await settled(statements);
	assert.deepEqual(refund?.params, [20, '7']);
	assert.deepEqual(ledger?.params.slice(0, 2), ['7', -0]);
	assert.equal(statements.some(({ sql }) => sql.includes('INSERT INTO chat_messages')), false);
});

test('a reply cut off after text reached the caller streams what was complete, keeps the hold and stores nothing', async (t) => {
	t.after(() => mock.restoreAll());
	// Up to the second text block's delta: no content_block_stop, message_delta or message_stop follows.
	claude(() => new Response(streamed(EVENTS.slice(0, 15)), { headers: { 'content-type': 'text/event-stream' } }));
	const { db, statements } = chatDb(1);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const response = await app.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	const [streamedBody, done] = response.body.split('event: done\n');
	const pieces = (streamedBody ?? '').split('\n\n').filter(Boolean).map((line) => JSON.parse(line.slice('data: '.length)));
	assert.deepEqual(JSON.parse(pieces.join('')), [{ type: 'info', msg: 'Hi' }]);
	assert.equal(done, 'data: "error"\n\n');
	const [, refund, ledger] = await settled(statements);
	assert.deepEqual(refund?.params, [0, '7']);
	assert.deepEqual(ledger?.params.slice(0, 2), ['7', -20]);
	assert.equal(statements.some(({ sql }) => sql.includes('INSERT INTO chat_messages')), false);
});
