import { useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { CandidateList, CandidateView, type Candidate } from './components/Candidates.tsx';

// Steps after the inputs, in order: each keeps its own results, and the chat writes into the latest one.
const SEARCHES = [{ id: 'fuzzy', title: 'fuzzy search' }, { id: 'hard', title: 'hard search' }];
// Found by the search once its API exists; until then there are none to pick.
const CANDIDATES: Candidate[] = [];
const OVERLAY = document.querySelector('#overlay')!;

function Search({ id, title, messages, children }: { id: string; title: string; messages: string[]; children?: ReactNode }) {
	return (
		<section id={id} className="search">
			<h2>{title}</h2>
			<ol className="results" aria-live="polite">{messages.map((message, index) => <li key={index}>{message}</li>)}</ol>
			{children}
		</section>
	);
}

// Where to look and what the site needs, then the fuzzy and hard search on it. #map, left of the panel, is left empty for the map view.
function RegionPage() {
	const [files, setFiles] = useState<File[]>([]);
	const [searches, setSearches] = useState(0);
	const [messages, setMessages] = useState<string[][]>(SEARCHES.map(() => []));
	const [selected, setSelected] = useState<Candidate>();
	function next(event: FormEvent) {
		event.preventDefault();
		setSearches(Math.max(searches, 1));
	}
	function send(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const input = event.currentTarget.elements.namedItem('message') as HTMLInputElement;
		setMessages(messages.map((list, index) => index === searches - 1 ? [...list, input.value] : list));
		input.value = '';
	}
	return (
		<>
			<form id="inputs" className={searches > 0 ? undefined : 'centered'} onSubmit={next}>
				<h2>region</h2>
				<label htmlFor="region" className="hint">what region</label>
				<div className="frame"><input id="region" name="region" /></div>
				<h2>requirements / input</h2>
				<label htmlFor="requirements" className="hint">describe everything the location must meet, and add documents such as PDFs</label>
				<textarea id="requirements" name="requirements" placeholder="text, or files" />
				<ul>{files.map((file, index) => <li key={index}>{file.name}</li>)}</ul>
				<label className="add">
					<span aria-hidden="true">+</span> add
					<input type="file" multiple onChange={(event) => setFiles([...files, ...event.target.files!])} />
				</label>
			</form>
			{SEARCHES.slice(0, searches).map((search, index) => (
				<Search key={search.id} id={search.id} title={search.title} messages={messages[index]!}>
					{search.id === 'fuzzy' ? <div className="apis" /> : null}
				</Search>
			))}
			{searches > 0 ? (
				<form className="chat" onSubmit={send}>
					<input name="message" aria-label="message" placeholder="discuss the results" required />
					<button aria-label="send">-&gt;</button>
				</form>
			) : null}
			{searches === 0 ? <button form="inputs" className="next">next step (fuzzy search)</button> : null}
			{searches === 1 ? <button type="button" className="next" onClick={() => setSearches(2)}>next step (hard search) (paid)</button> : null}
			{searches > 0 ? (
				<nav className="stepper" aria-label="steps">
					{[{ id: 'inputs', title: 'region and requirements' }, ...SEARCHES.slice(0, searches)].map((step, index) => (
						<a key={step.id} href={`#${step.id}`} title={step.title} aria-current={index === searches ? 'step' : undefined}>{index + 1}</a>
					))}
				</nav>
			) : null}
			{createPortal(
				selected !== undefined
					? <CandidateView candidate={selected} candidates={CANDIDATES} onSelect={setSelected} onClose={() => setSelected(undefined)} />
					: searches > 0 && CANDIDATES.length > 0 ? <CandidateList candidates={CANDIDATES} onSelect={setSelected} /> : null,
				OVERLAY,
			)}
		</>
	);
}

createRoot(document.querySelector('#root')!).render(<RegionPage />);
