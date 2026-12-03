import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mock, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { buildApp } from '../src/app.ts';
import type { Db, Outcome, Statement } from '../src/db.ts';
import { TEST_CONFIG } from './helpers.ts';

const AUTH = { authorization: `Bearer ${'a'.repeat(43)}` };
// (11 rounds x 200k input tokens x 10 + 128k output tokens x 50) / 1e6 + 20 Keenable units x 0.4 = 36.4 credits, rounded up.
const HOLD = 37;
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

// Answers the token lookup with account 7, the history read with HISTORY, and the credit hold with `held` rows (or `holdOutcome`).
function chatDb(held: number, holdOutcome?: Outcome) {
	const statements: Statement[] = [];
	const db: Db = async (batch) => {
		statements.push(...batch);
		if (holdOutcome !== undefined && batch[0]?.sql.includes('balance - ?')) return holdOutcome;
		return {
			ok: true,
			results: batch.map(({ sql }) => ({
				rows: sql.includes('access_tokens') ? [{ account_id: '7', auth_time: '2026-01-01 00:00:00' }] : sql.includes('FROM chat_messages') ? HISTORY : sql.includes('FROM projects') ? [{ id: '5' }] : [],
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

const sse = (events: object[]) => events.map((event) => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

// The settlement batch: the settle ledger row, the balance update and, when text came back, the stored turn.
async function settled(statements: Statement[]) {
	while (!statements.some(({ sql }) => sql.includes('LEAST'))) await setImmediate();
	await setImmediate();
	return statements.slice(statements.findIndex(({ sql }) => sql.includes('LEAST')));
}

test('chat needs an access token and enough credits for the hold', async (t) => {
	t.after(() => mock.restoreAll());
	const requests = claude(() => Response.json({}));
	const { db } = chatDb(0);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	assert.equal((await app.inject({ method: 'POST', url: '/api/chat', payload: { message: 'Hello' } })).statusCode, 401);
	const response = await app.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	assert.equal(response.statusCode, 402);
	const short = buildApp(TEST_CONFIG, chatDb(1, { ok: false, code: 'ER_CHECK_CONSTRAINT_VIOLATED', statement: 0 }).db, { write() {} });
	assert.equal((await short.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } })).statusCode, 402);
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
	const requests = claude(() => new Response(sse(EVENTS), { headers: { 'content-type': 'text/event-stream' } }));
	const { db, statements } = chatDb(1);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	const response = await app.inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	// The first block is a JSON array, the second is not valid JSON and becomes an info object; together they stream as one array.
	assert.equal(response.body, `data: ${JSON.stringify('[{"type":"info","msg":"Hi"}')}\n\ndata: ${JSON.stringify(',{"type":"info","msg":"There."}')}\n\ndata: "]"\n\nevent: done\ndata: "end_turn"\n\n`);
	assert.equal(requests[0]?.authorization, 'Bearer anthropic-key');
	assert.deepEqual(requests[0]?.body.messages, [...HISTORY, { role: 'user', content: 'Hello' }]);
	assert.deepEqual(requests[0]?.body.mcp_servers, [{ type: 'url', url: 'https://api.keenable.ai/mcp', name: 'keenable', authorization_token: 'keenable-key' }]);
	assert.deepEqual(requests[0]?.body.tools, [{ type: 'mcp_toolset', mcp_server_name: 'keenable', default_config: { enabled: false }, configs: { search_web_pages: { enabled: true }, fetch_page_content: { enabled: true } } }]);
	// The globe beside the chat follows the reply: fly_to objects for places, and demo datasets for heatmaps.
	assert.match(String((requests[0]?.body as { system?: unknown }).system), /"fly_to"[\s\S]*"scale"/);
	assert.match(String((requests[0]?.body as { system?: unknown }).system), /"dataset" instead of "image"/);
	// The acknowledgement before the searches already flies the globe when the request names a place, and its example shows how.
	assert.match(String((requests[0]?.body as { system?: unknown }).system), /when the request names a place, that first message also flies the globe there with a fly_to object/);
	assert.match(String((requests[0]?.body as { system?: unknown }).system), /The acknowledgement before your searches is its own message, such as \[\{"type": "info", [^\]]*\{"type": "fly_to", "Latitude": [\d.-]+, "Longitude": [\d.-]+, "scale": "\w+"\}\]/);
	// The hold is booked in the ledger in the same batch as the balance.
	const hold = statements.findIndex(({ sql }) => sql.includes('balance - ?'));
	assert.deepEqual(statements[hold + 1]?.params.slice(0, 1), [-HOLD]);
	// 1000 input and 500 output tokens are 0.035 credits, 2 searches and 3 fetched pages 2 more: rounded up to 3.
	const [ledger, balance, turn] = await settled(statements);
	assert.deepEqual(ledger?.params.slice(0, 3), [HOLD, 3, HOLD]);
	assert.match(String(ledger?.params[3]), new RegExp(`^${statements[hold + 1]?.params[1]}:settle$`));
	assert.deepEqual(balance?.params, [HOLD, 3, HOLD, '7']);
	assert.deepEqual(turn?.params, ['7', '5', 'Hello', '7', '5', '[{"type":"info","msg":"Hi"},{"type":"info","msg":"There."}]']);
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
	const [ledger] = await settled(statements);
	assert.deepEqual(ledger?.params.slice(0, 3), [HOLD, 0, HOLD]);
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
	const [ledger] = await settled(statements);
	assert.deepEqual(ledger?.params.slice(0, 3), [HOLD, HOLD, HOLD]);
	assert.equal(statements.some(({ sql }) => sql.includes('INSERT INTO chat_messages')), false);
});

test('a reply costing more than the hold is charged in full, as far as the balance reaches', async (t) => {
	t.after(() => mock.restoreAll());
	const usage = { input_tokens: 5_000_000, output_tokens: 128_000 };
	claude(() => new Response(sse(EVENTS.map((event) => (event.type === 'message_start' ? { ...event, message: { ...(event as { message: object }).message, usage } } : event.type === 'message_delta' ? { ...event, usage } : event))), { headers: { 'content-type': 'text/event-stream' } }));
	const lines: string[] = [];
	const { db, statements } = chatDb(1);
	await buildApp(TEST_CONFIG, db, { write: (line) => lines.push(line) }).inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	// 50 + 6.4 credits of tokens and 2 of Keenable: 59, not capped at the hold.
	const [ledger, balance] = await settled(statements);
	assert.deepEqual([ledger?.params.slice(0, 3), balance?.params], [[HOLD, 59, HOLD], [HOLD, 59, HOLD, '7']]);
	assert.ok(lines.some((line) => line.includes('chat reply cost more than its hold')));
});

test('a reply past MAX_TOOL_CALLS is stopped and pays the hold', async (t) => {
	t.after(() => mock.restoreAll());
	const tools = Array.from({ length: 12 }, (_, index) => [
		{ type: 'content_block_start', index, content_block: { type: 'mcp_tool_use', id: `t${index}`, name: 'search_web_pages', server_name: 'keenable', input: {} } },
		{ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: '{"query":"q"}' } },
		{ type: 'content_block_stop', index },
	]).flat();
	claude(() => new Response(sse([EVENTS[0]!, ...tools, ...EVENTS.slice(-2)]), { headers: { 'content-type': 'text/event-stream' } }));
	const { db, statements } = chatDb(1);
	const response = await buildApp(TEST_CONFIG, db, { write() {} }).inject({ method: 'POST', url: '/api/chat', headers: AUTH, payload: { message: 'Hello' } });
	// Unstopped, the 12 searches and the tokens would cost 5 credits and end with end_turn.
	assert.equal(response.body, 'event: done\ndata: "error"\n\n');
	const [ledger] = await settled(statements);
	assert.deepEqual(ledger?.params.slice(0, 3), [HOLD, HOLD, HOLD]);
});

test('a caller who leaves a reply Claude has started pays the hold, even before any text', async (t) => {
	t.after(() => mock.restoreAll());
	// Claude starts and keeps thinking: the stream ends only when the request is aborted.
	let opened = false;
	const started = () => opened;
	mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => new Response(new ReadableStream({
		start: (controller) => {
			opened = true;
			controller.enqueue(new TextEncoder().encode(sse([EVENTS[0]!])));
			init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
		},
	}), { headers: { 'content-type': 'text/event-stream' } }));
	const { db, statements } = chatDb(1);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	await app.listen({ port: 0, host: '127.0.0.1' });
	t.after(() => app.close());
	const body = JSON.stringify({ message: 'Hello' });
	// No text means no body yet (headers go out with the first write), so the caller leaves after a pause instead.
	const call = request({ port: (app.server.address() as AddressInfo).port, method: 'POST', path: '/api/chat', headers: { ...AUTH, 'content-type': 'application/json' } });
	call.on('error', () => {});
	call.end(body);
	while (!started()) await setImmediate();
	await new Promise((done) => setTimeout(done, 50));
	call.destroy();
	const [ledger] = await settled(statements);
	assert.deepEqual(ledger?.params.slice(0, 3), [HOLD, HOLD, HOLD]);
});

test('a chat names its project, the caller\'s own only: another account\'s or a malformed id is 404 before any hold', async (t) => {
	t.after(() => mock.restoreAll());
	const requests = claude(() => Response.json({}));
	const { db, statements } = chatDb(1);
	const app = buildApp(TEST_CONFIG, db, { write() {} });
	// The fake finds project 5 for this account; the owner check is in the SQL, so an unknown id finds nothing.
	const owned = await app.inject({ method: 'GET', url: '/api/chat?project=5', headers: AUTH });
	assert.equal(owned.statusCode, 200);
	assert.ok(statements.some(({ sql, params }) => sql.includes('FROM projects WHERE id = ? AND account_id = ?') && params[0] === '5' && params[1] === '7'));
	for (const url of ['/api/chat?project=abc', '/api/chat?project=1%20OR%201']) assert.equal((await app.inject({ method: 'GET', url, headers: AUTH })).statusCode, 404, url);
	assert.equal((await app.inject({ method: 'POST', url: '/api/chat?project=x', headers: AUTH, payload: { message: 'Hi' } })).statusCode, 404);
	assert.equal(statements.some(({ sql }) => sql.includes('balance - ?')), false);
	assert.equal(requests.length, 0);
});
