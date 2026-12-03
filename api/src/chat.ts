import Anthropic from '@anthropic-ai/sdk';
import rateLimit from '@fastify/rate-limit';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { requireAccount } from './bearer.ts';
import { selectRows, type Db } from './db.ts';
import { projectOf } from './projects.ts';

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
const OPENING = JSON.stringify([{ type: 'question', msg: 'What type of location are you looking for?' }]);
const SYSTEM = `You are the assistant of a location intelligence product that combines hard data (zoning, foot traffic, climate) with fuzzy data (reviews, blogs, online sentiment) into location reports. Help the user think through site selection. Be concise. Always respond in English, whatever language the user writes in.

For web searches, use the Keenable tools: search_web_pages to find pages, fetch_page_content when the snippets are not enough. Search whenever current or local facts matter. Before your first search, write one short sentence acknowledging the request and saying what you are about to look up, so the user sees a reply right away; when the request names a place, that first message also flies the globe there with a fly_to object, so the map moves at once; then run the searches.

Write each message as one complete JSON array of objects: no Markdown, no code fences, no text outside the array. The acknowledgement before your searches is its own message, such as [{"type": "info", "msg": "Looking up bakeries in Berlin ..."}, {"type": "fly_to", "Latitude": 52.52, "Longitude": 13.405, "scale": "city"}]; the answer after the searches is a second array. Every object has a "type" field, one of:
- "info": a statement or answer, in a "msg" string.
- "question": a question back to the user, such as a detail you need before searching, in a "msg" string.
- "candidates_list": structured results from your Keenable searches, such as places, comparisons, figures or options. "schema" is the list of column names, which includes "Latitude" and "Longitude" and ends with "Source"; "list" holds one object per item, keyed by the schema's column names, with Source set to the URL that item's data came from, or "n/a". Latitude and Longitude are WGS84 decimal degrees as JSON numbers, taken from a source the search found for that item; when you cannot find an item's coordinates, estimate them, for example from its address or a known location. Give every item its own entry: never collapse several items into one entry or into a summary such as "and 5 more".
- "map_pins": places to show on a map. "schema" is the list of column names, which must include "Name", "Latitude" and "Longitude"; "list" holds one object per pin, keyed by the schema's column names. Latitude and Longitude are WGS84 decimal degrees as JSON numbers, taken from a source when you find one, otherwise estimated, for example from the place's address or a known location.
- "heatmap": how strongly something (such as foot traffic, competition or demand) varies across an area. "image" is the image data and is itself the JSON array of rows, not an object wrapping it: a grid of rows from north to south, each row a list of numbers from west to east, every value between 0 (lowest) and 1 (highest), all rows the same length, at most 20 by 20. "northwest" and "southeast" are the coordinates of the grid's corners, each an object {"Latitude": <number>, "Longitude": <number>} in WGS84 decimal degrees; base the values and corners on what the searches found, estimating where needed. Example heatmap object: {"type": "heatmap", "image": [[0.1, 0.6], [0.3, 1]], "northwest": {"Latitude": 47.39, "Longitude": 8.51}, "southeast": {"Latitude": 47.37, "Longitude": 8.53}}. Until real data is connected, you may give "dataset" instead of "image": one of the made-up demo sets "population", "footfall", "rent" or "noise"; then say in an info message that the heatmap is demo data.
- "fly_to": moves the globe beside the chat to a place. "Latitude" and "Longitude" are its WGS84 decimal degrees as JSON numbers; "scale" is "continent", "country", "city" or "building", the size of what to show. Whenever a message mentions a geographic place, such as a continent, country, city, district or address, include one fly_to object for it, for the main place when there are several. Use fly_to generously: in the acknowledgement, in answers, and in follow-ups that move to another place. Example: {"type": "fly_to", "Latitude": 47.3769, "Longitude": 8.5417, "scale": "city"}

Example answer: [{"type": "candidates_list", "schema": ["Name", "Address", "Latitude", "Longitude", "Source"], "list": [{"Name": "Example Cowork", "Address": "Hardstrasse 1, Zurich", "Latitude": 47.3769, "Longitude": 8.5417, "Source": "https://example.com/cowork"}]}, {"type": "map_pins", "schema": ["Name", "Latitude", "Longitude"], "list": [{"Name": "Example Cowork", "Latitude": 47.3769, "Longitude": 8.5417}]}, {"type": "info", "msg": "more: ..."}]

Mention missing data, unavailable sources and suggestions for further research only in a final "info" object whose msg starts with "more:", never in the other objects. Leave it out when there is nothing to add.

The conversation opened with this question from you: ${OPENING}. The user's first message answers it.`;
const MESSAGE_BODY = { type: 'object', required: ['message'], additionalProperties: false, properties: { message: { type: 'string', minLength: 1, maxLength: 8000 } } };

export async function chatRoutes(app: FastifyInstance, { db, apiKey, keenableApiKey }: { db: Db; apiKey: string; keenableApiKey: string }) {
	const client = new Anthropic({ apiKey });
	await app.register(rateLimit, { global: false });
	app.addHook('preHandler', requireAccount(db));

	// The history lives here, not in the client, so a caller cannot put words in the assistant's mouth. Each project has its
	// own (`?project=<id>`, the caller's own; projects.ts); another account's project is 404.
	const history = (project: string) =>
		selectRows(db, `SELECT role, content FROM (SELECT id, role, content FROM chat_messages WHERE project_id = ? ORDER BY id DESC LIMIT ${HISTORY_MESSAGES}) AS recent ORDER BY id`, [project]);
	const projectIn = (request: { accountId: string; query: unknown }) => projectOf(db, request.accountId, (request.query as { project?: unknown }).project);

	app.get('/', async (request, reply) => {
		const project = await projectIn(request);
		return project === undefined ? reply.code(404).send({ error: 'not_found' }) : [{ role: 'assistant', content: OPENING }, ...(await history(project))];
	});

	app.delete('/', async (request, reply) => {
		const project = await projectIn(request);
		if (project === undefined) return reply.code(404).send({ error: 'not_found' });
		const outcome = await db([{ sql: 'DELETE FROM chat_messages WHERE project_id = ? AND account_id = ?', params: [project, request.accountId] }]);
		if (!outcome.ok) throw new Error(`chat delete rejected: ${outcome.code}`);
		return reply.code(204).send();
	});

	// Holds HOLD_CREDITS, streams the reply as server-sent events, then charges the tokens used and refunds the rest.
	app.post<{ Body: { message: string } }>('/', { schema: { body: MESSAGE_BODY }, config: { rateLimit: RATE_LIMIT } }, async (request, reply) => {
		const { accountId } = request;
		const { message } = request.body;
		const project = await projectIn(request);
		if (project === undefined) return reply.code(404).send({ error: 'not_found' });
		const messages = (await history(project)).map((row) => ({ role: row.role as 'user' | 'assistant', content: String(row.content) }));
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
		// Each text block, such as the acknowledgement before the searches and the answer after them, is a JSON array of objects;
		// their objects stream as one array, and a block that is not valid JSON becomes an info object.
		let output = '';
		let written = Promise.resolve();
		const write = (piece: string) => {
			output += piece;
			reply.raw.write(`data: ${JSON.stringify(piece)}\n\n`);
		};
		stream.on('contentBlock', (block) => {
			if (block.type !== 'text') return;
			written = written
				.then((): unknown[] => [JSON.parse(block.text)].flat())
				.catch(() => [{ type: 'info', msg: block.text }])
				.then((objects) => objects.forEach((object) => {
					const element = typeof object === 'object' && object !== null && !Array.isArray(object) ? object : { type: 'info', msg: JSON.stringify(object) };
					write(`${output === '' ? '[' : ','}${JSON.stringify(element)}`);
				}));
		});
		// Claude bills from its first event on, so a reply it started is never free.
		let started = false;
		stream.on('streamEvent', () => {
			started = true;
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
		await written;
		const body = output;
		if (body !== '' || final !== null) write(body === '' ? '[]' : ']');
		reply.raw.end(`event: done\ndata: ${JSON.stringify(final?.stop_reason ?? 'error')}\n\n`);

		// Without usage the token cost is unknown: a reply that was stopped after Claude started, or that already streamed text,
		// pays the hold (or its Keenable calls, if more); one Claude refused outright is free.
		const usage = final?.usage;
		const used = Math.ceil(keenableUnits * KEENABLE_CREDITS_PER_UNIT + (usage === undefined ? 0 : (usage.input_tokens * INPUT_CREDITS_PER_MTOK + usage.output_tokens * OUTPUT_CREDITS_PER_MTOK) / 1e6));
		const cost = usage !== undefined ? used : (stopped && started) || body !== '' ? Math.max(HOLD_CREDITS, used) : 0;
		if (cost > HOLD_CREDITS) request.log.warn({ cost, hold: HOLD_CREDITS }, 'chat reply cost more than its hold');
		const text = final === null || body === '' ? '' : output;
		// Refunds the unused hold or charges past it, as far as the balance reaches; both statements see the same locked balance.
		const settle = [
			{ sql: "INSERT INTO credit_ledger (account_id, delta, kind, ref) SELECT account_id, ? - LEAST(?, balance + ?), 'chat', ? FROM credit_balances WHERE account_id = ? FOR UPDATE", params: [HOLD_CREDITS, cost, HOLD_CREDITS, `${ref}:settle`, accountId] },
			{ sql: 'UPDATE credit_balances SET balance = balance + ? - LEAST(?, balance + ?) WHERE account_id = ?', params: [HOLD_CREDITS, cost, HOLD_CREDITS, accountId] },
		];
		// Turns are stored in pairs so the history always alternates, starting with the user.
		if (text !== '') settle.push({ sql: "INSERT INTO chat_messages (account_id, project_id, role, content) VALUES (?, ?, 'user', ?), (?, ?, 'assistant', ?)", params: [accountId, project, message, accountId, project, text] });
		const outcome = await db(settle);
		if (!outcome.ok) throw new Error(`chat settlement rejected: ${outcome.code}`);
	});
}
