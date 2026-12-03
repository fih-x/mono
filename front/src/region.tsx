import { useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';

// Where to look and what the site needs, then the fuzzy search on it. #map, left of the panel, is left empty for the map view.
function RegionPage() {
	const [files, setFiles] = useState<File[]>([]);
	const [searching, setSearching] = useState(false);
	const [messages, setMessages] = useState<string[]>([]);
	function next(event: FormEvent) {
		event.preventDefault();
		setSearching(true);
	}
	function send(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const input = event.currentTarget.elements.namedItem('message') as HTMLInputElement;
		setMessages([...messages, input.value]);
		input.value = '';
	}
	return (
		<>
			<form id="inputs" className={searching ? undefined : 'centered'} onSubmit={next}>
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
			{searching ? (
				<section className="fuzzy">
					<h2>fuzzy search</h2>
					<ol className="results" aria-live="polite">{messages.map((message, index) => <li key={index}>{message}</li>)}</ol>
					<div className="apis" />
					<form className="chat" onSubmit={send}>
						<input name="message" aria-label="message" placeholder="discuss the results" required />
						<button aria-label="send">-&gt;</button>
					</form>
				</section>
			) : null}
			{searching
				? <button type="button" className="next" disabled>next step (hard search) (paid)</button>
				: <button form="inputs" className="next">next step (fuzzy search)</button>}
		</>
	);
}

createRoot(document.querySelector('#root')!).render(<RegionPage />);
