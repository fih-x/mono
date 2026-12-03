import type { ReactNode } from 'react';
import type { Attachment, Fact, Message } from '../search.ts';
import { Icon } from './Icon.tsx';
import { Answer } from './Answer.tsx';

// Label and value rows, as in the parsed requirements, the deep search cards and the report table.
export function Facts({ facts }: { facts: Fact[] }) {
	return <dl className="facts">{facts.map((fact) => <div key={fact.key}><dt>{fact.key}</dt><dd>{fact.value}</dd></div>)}</dl>;
}

// One stage of the chat: open while current, folded to its summary once done.
export function Stage({ number, title, done, summary, children }: { number: string; title: string; done: boolean; summary: string; children?: ReactNode }) {
	return (
		<section className={done ? 'stage done' : 'stage'}>
			<h2>
				<span className="label">{number}</span>
				<span className="title">{title}</span>
				{done ? <><Icon name="check" /><span className="label">done</span></> : null}
			</h2>
			{done ? <p className="mono muted">{summary}</p> : children}
		</section>
	);
}

// Below the threads: a spinner until the reply's first text, then why the last send failed, if it did.
export function ChatStatus({ waiting, notice }: { waiting: boolean; notice: string | undefined }) {
	if (waiting) return <p className="waiting" role="status"><span className="spinner" aria-hidden="true" /> Waiting for Claude…</p>;
	return notice === undefined ? null : <p className="notice" role="alert">{notice}</p>;
}

function size(bytes: number): string {
	return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

// The chat of a stage: the assistant's Markdown replies, the user in bubbles, their files as chips.
export function Thread({ messages, files, onRemoveFile }: { messages: Message[]; files: Attachment[]; onRemoveFile: (index: number) => void }) {
	return (
		<>
			{messages.map((message, index) => (message.role === 'user' ? <p key={index} className="bubble">{message.text}</p> : <div key={index} className="reply"><Answer text={message.text} /></div>))}
			{files.length > 0 ? (
				<ul className="files">
					{files.map((file, index) => (
						<li key={index} className="file-chip">
							<Icon name="file-text" />
							<span>{file.name}</span>
							<span className="mono muted">{size(file.size)}</span>
							<button type="button" className="icon-button ghost" aria-label={`remove ${file.name}`} onClick={() => onRemoveFile(index)}><Icon name="x" /></button>
						</li>
					))}
				</ul>
			) : null}
		</>
	);
}
