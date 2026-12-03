import { Checkbox } from '@base-ui/react/checkbox';
import { linkable, type Candidate as Source, type SearchResult } from '../reports.ts';
import { Icon } from './Icon.tsx';

export type FuzzyState = { query: string; results: SearchResult[]; sources: Source[] } | 'searching' | 'failed';

const host = (url: string) => (URL.canParse(url) ? new URL(url).host : url);
// Keenable snippets can hold a whole page; the card shows the start.
const excerpt = (text: string) => (text.length > 280 ? `${text.slice(0, 280).trimEnd()}…` : text);

// The fuzzy search: what the web says about the region and its requirements, then the data sources Claude ranked for them,
// to pick for the deep search. One report fetches all picked sources, so the selection has one price.
export function Fuzzy({ found, picked, total, onPick }: { found: FuzzyState; picked: string[]; total: number | undefined; onPick: (urls: string[]) => void }) {
	if (found === 'searching') return <p>Searching the web…</p>;
	if (found === 'failed') return <p>The fuzzy search failed. Please try again in a minute.</p>;
	return (
		<>
			<p>{found.results.length} web results for “{found.query}”.</p>
			<ol className="cards">
				{found.results.map((result) => (
					<li key={result.url} className="card">
						<p className="head">{linkable(result.url) ? <a className="title" href={result.url} target="_blank" rel="noreferrer">{result.title}</a> : <span className="title">{result.title}</span>}</p>
						{result.snippet === null ? null : <p className="small muted">{excerpt(result.snippet)}</p>}
						<p className="mono muted">{host(result.url)}</p>
					</li>
				))}
			</ol>
			<p>{found.sources.length === 0 ? 'Claude found no data source for these requirements.' : 'Data sources Claude ranked for these requirements, most relevant first. Pick the ones the deep search fetches.'}</p>
			{found.sources.length === 0 ? null : (
				<fieldset className="card apis">
					<legend className="visually-hidden">Data sources for the deep search</legend>
					{found.sources.map((source) => (
						<label key={source.url} className="api">
							<Checkbox.Root className="checkbox" checked={picked.includes(source.url)} onCheckedChange={(checked) => onPick(checked ? [...picked, source.url] : picked.filter((url) => url !== source.url))}>
								<Checkbox.Indicator className="indicator"><Icon name="check" /></Checkbox.Indicator>
							</Checkbox.Root>
							<span className="title">{source.title}</span>
							<span className="small muted">{host(source.url)}</span>
						</label>
					))}
					<p className="total"><span>{picked.length} of {found.sources.length} sources, one report</span><span className="mono">{picked.length === 0 ? 'free until picked' : total === undefined ? 'pricing…' : `${total} credits`}</span></p>
				</fieldset>
			)}
		</>
	);
}
