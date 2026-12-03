import { api } from './api.ts';
import type { Message } from './search.ts';

// A Map, not an object literal, so an unexpected stop reason cannot match an inherited key.
export const NOTICES = new Map([
	['insufficient_credits', 'Not enough credits: each reply holds 37 until it is charged.'],
	['max_tokens', 'The reply was cut off at its length limit.'],
	['refusal', 'Claude declined to answer.'],
	['error', 'The reply failed.'],
]);

// Reads api's chat stream: each `data:` event is a piece of reply text, the closing `done` event carries the stop reason.
export async function readChat(body: ReadableStream<BufferSource>, onText: (text: string) => void): Promise<string> {
	const reader = body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = '';
	let stop = 'error';
	for (let read = await reader.read(); !read.done; read = await reader.read()) {
		const events = (buffer + read.value).split('\n\n');
		buffer = events.pop()!;
		for (const event of events) {
			const data: string = JSON.parse(event.slice(event.indexOf('data: ') + 'data: '.length));
			if (event.startsWith('event: done')) stop = data;
			else onText(data);
		}
	}
	return stop;
}

// The notice after a send: the stop reason's, or a failure when no reply text came back, so no send ends in silence.
export function noticeFor(stop: string, replied: boolean): string | undefined {
	return NOTICES.get(stop) ?? (replied ? undefined : NOTICES.get('error'));
}

// Sends one message and streams the reply into onText. Resolves to the stop reason, and whether api took the message: a refused
// one (402 for too few credits, else error) is stored nowhere.
export async function sendChat(project: string, message: string, onText: (text: string) => void): Promise<{ accepted: boolean; stop: string }> {
	const res = await api('POST', `/api/projects/${encodeURIComponent(project)}/chat`, { message });
	if (!res.ok) return { accepted: false, stop: res.status === 402 ? 'insufficient_credits' : 'error' };
	return { accepted: true, stop: await readChat(res.body!, onText) };
}

// A project's stored conversation (GET /api/projects/:id/chat, opening question first) as the region page's thread lines.
export function historyMessages(turns: { role: Message['role']; content: string }[]): Message[] {
	return turns.map((turn) => ({ role: turn.role, text: turn.content }));
}
