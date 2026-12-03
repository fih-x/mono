import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { api, getJson } from './api.ts';
import { cellLink, splitTables } from './chat-markdown.ts';
import { readChat } from './chat-stream.ts';

interface Turn {
	role: 'user' | 'assistant';
	content: string;
}

const BALANCE_POLL_MS = 2000;
// A Map, not an object literal, so an unexpected stop reason cannot match an inherited key.
const NOTICES = new Map([
	['insufficient_credits', 'Not enough credits: each reply holds 20 until it is charged.'],
	['max_tokens', 'The reply was cut off at its length limit.'],
	['refusal', 'Claude declined to answer.'],
	['error', 'The reply failed.'],
]);

// Every visit starts a new conversation: the stored history is cleared before React mounts, so what Claude remembers matches the blank page.
if (!(await api('DELETE', '/api/chat')).ok) throw new Error('Chat history could not be cleared');
// Polled outside React so the balance moves live through each reply's hold and refund; components read it with useSyncExternalStore.
const BALANCE = { value: (await getJson<{ balance: string }>('/api/credits/balance')).balance, listeners: new Set<() => void>() };
setInterval(async () => {
	BALANCE.value = (await getJson<{ balance: string }>('/api/credits/balance')).balance;
	BALANCE.listeners.forEach((listener) => listener());
}, BALANCE_POLL_MS);

function subscribe(listener: () => void) {
	BALANCE.listeners.add(listener);
	return () => BALANCE.listeners.delete(listener);
}

function Cell({ text }: { text: string }) {
	const link = cellLink(text);
	return link === undefined ? <>{text}</> : <a href={link.href} target="_blank" rel="noreferrer">{link.text}</a>;
}

// Markdown tables in a reply render as tables; everything else stays plain text.
function Reply({ text }: { text: string }) {
	return splitTables(text).map((block, index) =>
		block.kind === 'text' ? <div key={index}>{block.text}</div> : (
			<div key={index} className="table">
				<table>
					<thead><tr>{block.header.map((cell, column) => <th key={column}><Cell text={cell} /></th>)}</tr></thead>
					<tbody>{block.rows.map((row, line) => <tr key={line}>{row.map((cell, column) => <td key={column}><Cell text={cell} /></td>)}</tr>)}</tbody>
				</table>
			</div>
		),
	);
}

function ChatPage() {
	const balance = useSyncExternalStore(subscribe, () => BALANCE.value);
	const [turns, setTurns] = useState<Turn[]>([]);
	const [draft, setDraft] = useState('');
	const [pending, setPending] = useState(false);
	const [notice, setNotice] = useState<string>();
	async function send(event: FormEvent) {
		event.preventDefault();
		setPending(true);
		setNotice(undefined);
		setDraft('');
		setTurns((current) => [...current, { role: 'user', content: draft }, { role: 'assistant', content: '' }]);
		const res = await api('POST', '/api/chat', { message: draft });
		// A refused request stores nothing, so its placeholder turns go away again.
		if (!res.ok) setTurns((current) => current.slice(0, -2));
		const stop = res.ok ? await readChat(res.body!, (text) => setTurns((current) => [...current.slice(0, -1), { role: 'assistant', content: current.at(-1)!.content + text }])) : res.status === 402 ? 'insufficient_credits' : 'error';
		setNotice(NOTICES.get(stop));
		setPending(false);
	}
	async function clear() {
		if ((await api('DELETE', '/api/chat')).ok) setTurns([]);
	}
	return (
		<>
			<h1>Chat</h1>
			<p>Balance: <span>{balance}</span> credits · <a href="/app/">Account</a></p>
			<ol className="chat">{turns.map((turn, index) => <li key={index} className={turn.role}>{turn.role === 'assistant' ? <Reply text={turn.content} /> : turn.content}</li>)}</ol>
			{pending ? <p className="waiting" role="status"><span className="spinner" aria-hidden="true" /> Waiting for Claude…</p> : null}
			{notice === undefined ? null : <p className="error">{notice}</p>}
			<form onSubmit={send}>
				<label>Message <input name="message" maxLength={8000} required value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
				<button disabled={pending}>Send</button>
			</form>
			<button type="button" className="danger" disabled={pending} onClick={clear}>Clear history</button>
		</>
	);
}

document.title = 'Chat';
createRoot(document.querySelector('#root')!).render(<ChatPage />);
