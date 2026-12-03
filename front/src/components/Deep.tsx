import { linkable, type Report } from '../reports.ts';
import { Reply } from './Reply.tsx';

// Where the deep search stands: not run yet, running, refused (api could not start it, or the price changed and waits for
// a new confirmation), or the report api wrote, done or failed.
export type DeepState = 'idle' | 'running' | 'unavailable' | { priceChanged: number } | Report;

// The deep search: one paid report on the sources picked in the fuzzy search. Its body and sources come from the web and
// Claude: the body renders as safe Markdown (Reply: no raw HTML, unsafe links dropped); only https sources become links.
export function Deep({ state, sources, onRetry, onConfirm }: { state: DeepState; sources: number; onRetry: () => void; onConfirm: (price: number) => void }) {
	if (state === 'idle') return <p>Pick data sources in the fuzzy search, then run the deep search on them.</p>;
	if (state === 'running') return <p className="waiting" role="status"><span className="spinner" aria-hidden="true" /> Fetching {sources} sources and writing the report…</p>;
	// A retry repeats the same order (its idempotency key), so api charges it at most once.
	if (state === 'unavailable') return <p className="notice" role="alert">The deep search did not answer. <button type="button" className="button outline sm" onClick={onRetry}>Try again</button></p>;
	if ('priceChanged' in state) {
		return (
			<p className="notice" role="alert">
				The price changed to {state.priceChanged} credits. <button type="button" className="button outline sm" onClick={() => onConfirm(state.priceChanged)}>Run for {state.priceChanged} credits</button>
			</p>
		);
	}
	if (state.status === 'failed') return <p className="notice" role="alert">The report failed; its {state.price} credits were refunded.</p>;
	return (
		<>
			<p>Report on {state.sources.length} sources, {state.price} credits.</p>
			<ul className="sources">{state.sources.map((url) => <li key={url}>{linkable(url) ? <a href={url} target="_blank" rel="noreferrer">{url}</a> : <code>{url}</code>}</li>)}</ul>
			{state.body === null ? null : <div className="reply"><Reply text={state.body} /></div>}
		</>
	);
}
