import { useState, type FormEvent } from 'react';
import { buy, linkable, newOrder, quote, search, type Candidate, type Order, type SearchResult } from '../reports.ts';

// Search is free; a report is priced by api, confirmed once, and bought with an order whose key makes retries safe.
export function Search() {
	const [query, setQuery] = useState('');
	const [found, setFound] = useState<{ query: string; results: SearchResult[]; candidates: Candidate[] }>();
	const [selected, setSelected] = useState<string[]>([]);
	const [order, setOrder] = useState<Order>();
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState<string>();
	async function find(event: FormEvent) {
		event.preventDefault();
		const answer = await search(query);
		setMessage(answer === undefined ? 'Search failed. Please try again in a minute.' : undefined);
		if (answer === undefined) return;
		setFound({ query, ...answer });
		setSelected([]);
		setOrder(undefined);
	}
	async function getReport(query: string) {
		const price = await quote(query, selected);
		if (price === undefined) setMessage('The report could not be priced.');
		else await confirmAndBuy(query, price);
	}
	async function confirmAndBuy(query: string, price: number) {
		if (confirm(`This report costs ${price} credits. Buy it?`)) await submit(newOrder(query, selected, price));
	}
	async function submit(next: Order) {
		setOrder(next);
		setBusy(true);
		setMessage(undefined);
		const outcome = await buy(next);
		setBusy(false);
		if (outcome === undefined) setMessage('The report could not be created.');
		else if ('priceChanged' in outcome) await confirmAndBuy(next.query, outcome.priceChanged);
		else location.hash = `#report/${outcome.id}`;
	}
	return (
		<>
			<h1>Search</h1>
			<form onSubmit={find}>
				<label>Query <input maxLength={500} required value={query} onChange={(event) => setQuery(event.target.value)} /></label>
				<button>Search</button>
			</form>
			{message === undefined ? null : <p className="error">{message}</p>}
			{found === undefined ? null : (
				<>
					<h2>Results</h2>
					<ul>
						{found.results.map((result) => (
							<li key={result.url}>
								{linkable(result.url) ? <a href={result.url} rel="noreferrer">{result.title}</a> : result.title}
								{result.snippet === null ? null : <p>{result.snippet}</p>}
							</li>
						))}
					</ul>
					<h2>Data sources</h2>
					<ul>
						{found.candidates.map((candidate) => (
							<li key={candidate.url}>
								<label>
									<input type="checkbox" checked={selected.includes(candidate.url)} onChange={() => setSelected(selected.includes(candidate.url) ? selected.filter((url) => url !== candidate.url) : [...selected, candidate.url])} />
									{candidate.title} <code>{candidate.url}</code>
								</label>
							</li>
						))}
					</ul>
					<button type="button" disabled={selected.length === 0 || busy} onClick={() => getReport(found.query)}>{busy ? 'Creating report…' : 'Get report'}</button>
					{order === undefined || busy || message === undefined ? null : <button type="button" onClick={() => submit(order)}>Try again</button>}
				</>
			)}
		</>
	);
}
