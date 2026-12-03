import type { ReactNode } from 'react';
import type { Attachment, Fact, Message, Searched } from '../search.ts';
import { Icon } from './Icon.tsx';
import { Answer } from './Answer.tsx';

// Label and value rows, as in the parsed requirements, the deep search cards and the report table.
export function Facts({ facts }: { facts: Fact[] }) {
	return <dl className="facts">{facts.map((fact) => <div key={fact.key}><dt>{fact.key}</dt><dd>{fact.value}</dd></div>)}</dl>;
}

// One stage of the chat: open under its title while current; once done, a row with its summary that opens it again.
export function Stage({ number, title, done, summary, onOpen, children }: { number: string; title: string; done: boolean; summary: string; onOpen?: () => void; children?: ReactNode }) {
	return (
		<section className="stage">
			{done ? (
				<button type="button" className="stage-row" onClick={onOpen}>
					<span className="label muted">{number}</span>
					<span className="title">{title}</span>
					<span className="label muted">{summary}</span>
				</button>
			) : (
				<>
					<h2><span className="label">{number}</span>{title}</h2>
					{children}
				</>
			)}
		</section>
	);
}

// Below the threads: a spinner until the reply's first text, then why the last send failed, if it did.
export function ChatStatus({ waiting, notice }: { waiting: boolean; notice: string | undefined }) {
	if (waiting) return <p className="waiting" role="status"><span className="spinner" aria-hidden="true" /> Waiting for Claude…</p>;
	return notice === undefined ? null : <p className="notice" role="alert">{notice}</p>;
}

// After a search: every source it read with what it returned, then what it left out, so the result can be checked.
export function SearchReport({ title, restTitle, searched }: { title: string; restTitle: string; searched: Searched }) {
	if (searched.sources.length === 0) return null;
	return (
		<section className="card searched">
			<p className="head"><span className="label">{title}</span><span className="label muted">{searched.meta}</span></p>
			<ul>
				{searched.sources.map((source) => (
					<li key={source.name}>
						<span><span className="title">{source.name}</span><span className="muted">{source.detail}</span></span>
						<span className="mono">{source.result}</span>
						<a href={source.url} target="_blank" rel="noreferrer" className="muted" aria-label={`open ${source.name}`}><Icon name="arrow-up-right" /></a>
					</li>
				))}
			</ul>
			{searched.rest.length === 0 ? null : <><p className="label">{restTitle}</p><Facts facts={searched.rest} /></>}
		</section>
	);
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
							<span className="label muted">{size(file.size)}</span>
							<button type="button" className="icon-button ghost muted" aria-label={`remove ${file.name}`} onClick={() => onRemoveFile(index)}><Icon name="x" /></button>
						</li>
					))}
				</ul>
			) : null}
		</>
	);
}
