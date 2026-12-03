import Anthropic from '@anthropic-ai/sdk';
import rateLimit from '@fastify/rate-limit';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { requireAccount } from './bearer.ts';
import { selectRows, type Db } from './db.ts';

const MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 4096;
const HISTORY_MESSAGES = 20;
// 1 credit = $0.01 of Claude Opus 5.5 list price: $4 per million input tokens, $20 per million output tokens.
const INPUT_CREDITS_PER_MTOK = 400;
const OUTPUT_CREDITS_PER_MTOK = 2000;
// Reserved before each reply, enough for a full history and MAX_TOKENS of output; the unused part is refunded.
const HOLD_CREDITS = 60;
const RATE_LIMIT = { max: 20, timeWindow: '1 minute' };
const SYSTEM = 'You are the assistant of a location intelligence product that combines hard data (zoning, foot traffic, climate) with fuzzy data (reviews, blogs, online sentiment) into location reports. Help the user think through site selection. Be concise.';
const MESSAGE_BODY = { type: 'object', required: ['message'], additionalProperties: false, properties: { message: { type: 'string', minLength: 1, maxLength: 8000 } } };

export async function chatRoutes(app: FastifyInstance, { db, apiKey }: { db: Db; apiKey: string }) {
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
		const hold = await db([{ sql: 'UPDATE credit_balances SET balance = balance - ? WHERE account_id = ? AND balance >= ?', params: [HOLD_CREDITS, accountId, HOLD_CREDITS] }]);
		if (!hold.ok) throw new Error(`credit hold rejected: ${hold.code}`);
		if (hold.results[0]?.affectedRows !== 1) return reply.code(402).send({ error: 'insufficient_credits' });

		reply.hijack();
		reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
		const stream = client.beta.messages.stream({
			model: MODEL,
			max_tokens: MAX_TOKENS,
			betas: ['server-side-fallback-2026-07-01'],
			fallbacks: 'default',
			output_config: { effort: 'low' },
			system: SYSTEM,
			messages: [...messages, { role: 'user', content: message }],
		});
		let streamed = false;
		stream.on('text', (text) => {
			streamed = true;
			reply.raw.write(`data: ${JSON.stringify(text)}\n\n`);
		});
		reply.raw.on('close', () => stream.abort());
		// Logs the error class only: API errors can quote the request.
		const final = await stream.finalMessage().catch((error: Error) => (request.log.error({ type: error.name }, 'chat reply failed'), null));
		reply.raw.end(`event: done\ndata: ${JSON.stringify(final?.stop_reason ?? 'error')}\n\n`);

		// A failed reply is free unless text already reached the caller; then the hold pays for it.
		const usage = final?.usage;
		const cost = usage === undefined ? (streamed ? HOLD_CREDITS : 0) : Math.min(HOLD_CREDITS, Math.ceil((usage.input_tokens * INPUT_CREDITS_PER_MTOK + usage.output_tokens * OUTPUT_CREDITS_PER_MTOK) / 1e6));
		const text = final?.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('') ?? '';
		const settle = [
			{ sql: 'UPDATE credit_balances SET balance = balance + ? WHERE account_id = ?', params: [HOLD_CREDITS - cost, accountId] },
			{ sql: "INSERT INTO credit_ledger (account_id, delta, kind, ref) VALUES (?, ?, 'chat', ?)", params: [accountId, -cost, randomUUID()] },
		];
		// Turns are stored in pairs so the history always alternates, starting with the user.
		if (text !== '') settle.push({ sql: "INSERT INTO chat_messages (account_id, role, content) VALUES (?, 'user', ?), (?, 'assistant', ?)", params: [accountId, message, accountId, text] });
		const outcome = await db(settle);
		if (!outcome.ok) throw new Error(`chat settlement rejected: ${outcome.code}`);
	});
}
