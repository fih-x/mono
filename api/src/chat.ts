import Anthropic from '@anthropic-ai/sdk';
import rateLimit from '@fastify/rate-limit';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { requireAccount } from './bearer.ts';
import { selectRows, type Db } from './db.ts';

const MODEL = 'claude-haiku-5-5';
// Claude Haiku 5.5's output ceiling, thinking included.
const MAX_TOKENS = 128000;
const HISTORY_MESSAGES = 20;
// 1 credit = $0.01 of Claude Haiku 5.5 list price: $0.10 per million input tokens, $0.50 per million output tokens.
const INPUT_CREDITS_PER_MTOK = 10;
const OUTPUT_CREDITS_PER_MTOK = 50;
// Keenable bills $0.004 per search and per fetched page.
const KEENABLE_CREDITS_PER_UNIT = 0.4;
// A reply that goes past either bound is stopped.
const MAX_TOOL_CALLS = 10;
const MAX_KEENABLE_UNITS = 20;
// Claude Haiku 5.5's input window: no round of a reply can send more.
const CONTEXT_TOKENS = 200000;
// Reserved before each reply: the most a reply within the bounds above can cost, every tool round resending a full window.
// The unused part is refunded.
const HOLD_CREDITS = Math.ceil(((MAX_TOOL_CALLS + 1) * CONTEXT_TOKENS * INPUT_CREDITS_PER_MTOK + MAX_TOKENS * OUTPUT_CREDITS_PER_MTOK) / 1e6 + MAX_KEENABLE_UNITS * KEENABLE_CREDITS_PER_UNIT);
const RATE_LIMIT = { max: 20, timeWindow: '1 minute' };
// Anthropic connects to Keenable's MCP server itself; only search and fetch are enabled, not the account's billing.
const KEENABLE = { type: 'url', url: 'https://api.keenable.ai/mcp', name: 'keenable' } as const;
const KEENABLE_TOOLS = { type: 'mcp_toolset', mcp_server_name: KEENABLE.name, default_config: { enabled: false }, configs: { search_web_pages: { enabled: true }, fetch_page_content: { enabled: true } } } as const;
const SYSTEM = `You are the assistant of a location intelligence product that combines hard data (zoning, foot traffic, climate) with fuzzy data (reviews, blogs, online sentiment) into location reports. Help the user think through site selection. Be concise. Always respond in English, whatever language the user writes in.

For web searches, use the Keenable tools: search_web_pages to find pages, fetch_page_content when the snippets are not enough. Search whenever current or local facts matter. Before your first search, write one short sentence acknowledging the request and saying what you are about to look up, so the user sees a reply right away; then run the searches.

Whenever an answer contains structured data, such as a list of places, comparisons, figures or options, present it as a Markdown table. Give every table a Source column, and fill it in each row with the URL that row's data came from; write "n/a" when a row has no web source. Give every item its own row: never collapse several items into one row or into a summary line such as "and 5 more".

Mention missing data, unavailable sources and suggestions for further research only in a final section titled "more:", never in the main answer. Leave the section out when there is nothing to add.`;
const MESSAGE_BODY = { type: 'object', required: ['message'], additionalProperties: false, properties: { message: { type: 'string', minLength: 1, maxLength: 8000 } } };

export async function chatRoutes(app: FastifyInstance, { db, apiKey, keenableApiKey }: { db: Db; apiKey: string; keenableApiKey: string }) {
	const client = new Anthropic({ apiKey });
	await app.register(rateLimit, { global: false });
	app.addHook('preHandler', requireAccount(db));

	// The history lives here, not in the client, so a caller cannot put words in the assistant's mouth.
	const history = (accountId: string) =>
		selectRows(db, `SELECT role, content FROM (SELECT id, role, content FROM chat_messages WHERE account_id = ? ORDER BY id DESC LIMIT ${HISTORY_MESSAGES}) AS recent ORDER BY id`, [accountId]);

	app.get('/', async (request) => history(request.accountId));

	app.delete('/', async (request, reply) => {
		const outcome = await db([{ sql: 'DELETE FROM chat_messages WHERE account_id = ?', params: [request.accountId] }]);
		if (!outcome.ok) throw new Error(`chat delete rejected: ${outcome.code}`);
		return reply.code(204).send();
	});

	// Holds HOLD_CREDITS, streams the reply as server-sent events, then charges the tokens used and refunds the rest.
	app.post<{ Body: { message: string } }>('/', { schema: { body: MESSAGE_BODY }, config: { rateLimit: RATE_LIMIT } }, async (request, reply) => {
		const { accountId } = request;
		const { message } = request.body;
		const messages = (await history(accountId)).map((row) => ({ role: row.role as 'user' | 'assistant', content: String(row.content) }));
		// The hold is booked in the ledger like a charge, so ledger and balance agree even if the reply never settles.
		// CHECK (balance >= 0) rejects a hold the balance cannot cover.
		const ref = randomUUID();
		const hold = await db([
			{ sql: 'UPDATE credit_balances SET balance = balance - ? WHERE account_id = ?', params: [HOLD_CREDITS, accountId] },
			{ sql: "INSERT INTO credit_ledger (account_id, delta, kind, ref) SELECT account_id, ?, 'chat', ? FROM credit_balances WHERE account_id = ?", params: [-HOLD_CREDITS, ref, accountId] },
		]);
		if (!hold.ok && hold.code !== 'ER_CHECK_CONSTRAINT_VIOLATED') throw new Error(`credit hold rejected: ${hold.code}`);
		if (!hold.ok || hold.results[0]?.affectedRows !== 1) return reply.code(402).send({ error: 'insufficient_credits' });

		reply.hijack();
		reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
		const stream = client.beta.messages.stream({
			model: MODEL,
			max_tokens: MAX_TOKENS,
			betas: ['mcp-client-2025-11-20'],
			mcp_servers: [{ ...KEENABLE, authorization_token: keenableApiKey }],
			tools: [KEENABLE_TOOLS],
			output_config: { effort: 'high' },
			system: SYSTEM,
			messages: [...messages, { role: 'user', content: message }],
		});
		let streamed = false;
		stream.on('text', (text) => {
			streamed = true;
			reply.raw.write(`data: ${JSON.stringify(text)}\n\n`);
		});
		// Text blocks around tool calls, such as the acknowledgement and the answer after the searches, are separate paragraphs.
		let textBlocks = 0;
		// Claude bills from its first event on, so a reply it started is never free.
		let started = false;
		stream.on('streamEvent', (event) => {
			started = true;
			if (event.type === 'content_block_start' && event.content_block.type === 'text' && textBlocks++ > 0) reply.raw.write(`data: ${JSON.stringify('\n\n')}\n\n`);
		});
		// Keenable calls are counted as they happen; past MAX_TOOL_CALLS or MAX_KEENABLE_UNITS the reply is stopped.
		let toolCalls = 0;
		let keenableUnits = 0;
		let stopped = false;
		const stop = () => {
			stopped = true;
			stream.abort();
		};
		stream.on('contentBlock', (block) => {
			if (block.type !== 'mcp_tool_use') return;
			toolCalls++;
			keenableUnits += block.name === 'fetch_page_content' ? ((block.input as { urls?: unknown[] }).urls?.length ?? 1) : 1;
			if (toolCalls > MAX_TOOL_CALLS || keenableUnits > MAX_KEENABLE_UNITS) stop();
		});
		reply.raw.on('close', () => stream.ended || stop());
		// Logs the error class only: API errors can quote the request.
		const final = await stream.finalMessage().catch((error: Error) => (request.log.error({ type: error.name }, 'chat reply failed'), null));
		reply.raw.end(`event: done\ndata: ${JSON.stringify(final?.stop_reason ?? 'error')}\n\n`);

		// Without usage the token cost is unknown: a reply that was stopped after Claude started, or that already streamed text,
		// pays the hold (or its Keenable calls, if more); one Claude refused outright is free.
		const usage = final?.usage;
		const used = Math.ceil(keenableUnits * KEENABLE_CREDITS_PER_UNIT + (usage === undefined ? 0 : (usage.input_tokens * INPUT_CREDITS_PER_MTOK + usage.output_tokens * OUTPUT_CREDITS_PER_MTOK) / 1e6));
		const cost = usage !== undefined ? used : (stopped && started) || streamed ? Math.max(HOLD_CREDITS, used) : 0;
		if (cost > HOLD_CREDITS) request.log.warn({ cost, hold: HOLD_CREDITS }, 'chat reply cost more than its hold');
		const text = final?.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n\n') ?? '';
		// Refunds the unused hold or charges past it, as far as the balance reaches; both statements see the same locked balance.
		const settle = [
			{ sql: "INSERT INTO credit_ledger (account_id, delta, kind, ref) SELECT account_id, ? - LEAST(?, balance + ?), 'chat', ? FROM credit_balances WHERE account_id = ? FOR UPDATE", params: [HOLD_CREDITS, cost, HOLD_CREDITS, `${ref}:settle`, accountId] },
			{ sql: 'UPDATE credit_balances SET balance = balance + ? - LEAST(?, balance + ?) WHERE account_id = ?', params: [HOLD_CREDITS, cost, HOLD_CREDITS, accountId] },
		];
		// Turns are stored in pairs so the history always alternates, starting with the user.
		if (text !== '') settle.push({ sql: "INSERT INTO chat_messages (account_id, role, content) VALUES (?, 'user', ?), (?, 'assistant', ?)", params: [accountId, message, accountId, text] });
		const outcome = await db(settle);
		if (!outcome.ok) throw new Error(`chat settlement rejected: ${outcome.code}`);
	});
}
