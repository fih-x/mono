import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { useRef, useState, useSyncExternalStore } from 'react';
import type { Candidate, Report } from '../search.ts';
import { Icon } from './Icon.tsx';
import { Facts } from './Primitives.tsx';

function onSelectionChange(callback: () => void) {
	document.addEventListener('selectionchange', callback);
	return () => document.removeEventListener('selectionchange', callback);
}

// The text selected inside container, or '' when the selection is empty or reaches outside it.
function selectedText(container: Element | null): string {
	const selection = getSelection()!;
	if (container === null || selection.isCollapsed || !container.contains(selection.anchorNode) || !container.contains(selection.focusNode)) return '';
	return selection.toString().trim();
}

// The candidates the search found, over the map; picking one shows it.
export function CandidateList({ candidates, selected, onSelect }: { candidates: Candidate[]; selected?: Candidate; onSelect: (candidate: Candidate) => void }) {
	return (
		<nav className="candidates" aria-labelledby="candidates-title">
			<div className="head"><h3 id="candidates-title" className="label">Candidates</h3><span className="mono">{candidates.length}</span></div>
			<ul>
				{candidates.map((candidate) => (
					<li key={candidate.id}>
						<button type="button" aria-current={candidate === selected ? 'true' : undefined} onClick={() => onSelect(candidate)}>
							<span className="label muted">{candidate.index}</span><span className="name">{candidate.name}</span><span className="mono muted">{candidate.score}</span>
						</button>
					</li>
				))}
			</ul>
		</nav>
	);
}

// The generated document on a candidate; text marked in it can be handed to the chat as context.
function ReportPage({ candidate, report, onQuote }: { candidate: Candidate; report: Report | undefined; onQuote: (text: string) => void }) {
	const page = useRef<HTMLElement>(null);
	const selected = useSyncExternalStore(onSelectionChange, () => selectedText(page.current));
	function quote() {
		onQuote(selected);
		getSelection()!.removeAllRanges();
	}
	return (
		<div className="report">
			<article ref={page} className="page">
				<p className="label">Site report</p>
				<h2>{candidate.name}</h2>
				{report === undefined ? <p className="mono muted">no report yet</p> : (
					<>
						<p className="mono muted">{report.meta}</p>
						<hr />
						<h3>Summary</h3>
						<p>{report.summary}</p>
						<h3>Key data</h3>
						<Facts facts={report.facts} />
						<h3>Risks</h3>
						<ul>{report.risks.map((risk) => <li key={risk}>– {risk}</li>)}</ul>
					</>
				)}
			</article>
			{selected === '' ? null : <button type="button" className="button secondary sm quote" onClick={quote}>Add selection to chat</button>}
		</div>
	);
}

// One candidate in the left pane: a toolbar over either the map, which shows through with the list to switch candidates, or its report, stepped through with previous and next.
export function CandidateView({ candidate, candidates, report, onSelect, onClose, onQuote }: { candidate: Candidate; candidates: Candidate[]; report: Report | undefined; onSelect: (candidate: Candidate) => void; onClose: () => void; onQuote: (text: string) => void }) {
	const [view, setView] = useState<'map' | 'report'>('map');
	const at = candidates.indexOf(candidate);
	return (
		<section className="candidate" aria-labelledby="candidate-title">
			<header className="toolbar">
				<button type="button" className="icon-button ghost" aria-label="back to the deep search" onClick={onClose}><Icon name="arrow-left" /></button>
				<div className="title">
					<h2 id="candidate-title">{candidate.name}</h2>
					<p className="mono muted">candidate {candidate.index} of {candidates.length}</p>
				</div>
				{view === 'report' ? (
					<>
						<button type="button" className="icon-button outline" aria-label="previous candidate" disabled={at === 0} onClick={() => onSelect(candidates[at - 1]!)}><Icon name="chevron-left" /></button>
						<button type="button" className="icon-button outline" aria-label="next candidate" disabled={at === candidates.length - 1} onClick={() => onSelect(candidates[at + 1]!)}><Icon name="chevron-right" /></button>
					</>
				) : null}
				<ToggleGroup className="segmented" aria-label="view" value={[view]} onValueChange={([next]) => next === undefined || setView(next as typeof view)}>
					<Toggle value="map"><Icon name="map" />Map</Toggle>
					<Toggle value="report"><Icon name="file-text" />Report</Toggle>
				</ToggleGroup>
			</header>
			{view === 'report' ? <ReportPage candidate={candidate} report={report} onQuote={onQuote} /> : <div className="window"><CandidateList candidates={candidates} selected={candidate} onSelect={onSelect} /></div>}
		</section>
	);
}
