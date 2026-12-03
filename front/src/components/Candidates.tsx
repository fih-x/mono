import { useState } from 'react';

export interface Candidate {
	id: string;
	name: string;
}

// The candidates the search found, over the map; picking one opens it.
export function CandidateList({ candidates, onSelect }: { candidates: Candidate[]; onSelect: (candidate: Candidate) => void }) {
	return (
		<nav className="candidates" aria-labelledby="candidates-title">
			<h2 id="candidates-title">candidates</h2>
			<ul>{candidates.map((candidate) => <li key={candidate.id}><button type="button" onClick={() => onSelect(candidate)}>{candidate.name}</button></li>)}</ul>
		</nav>
	);
}

// One candidate, framed over the map pane: the map shows through in map view, its report covers it in pdf view.
export function CandidateView({ candidate, candidates, onSelect, onClose }: { candidate: Candidate; candidates: Candidate[]; onSelect: (candidate: Candidate) => void; onClose: () => void }) {
	const [view, setView] = useState<'map' | 'pdf'>('map');
	return (
		<section className={`candidate ${view}`} aria-labelledby="candidate-title">
			<header>
				<button type="button" className="back" aria-label="back to all candidates" onClick={onClose}>&lt;-</button>
				<div>
					<h2 id="candidate-title">{candidate.name}</h2>
					<select aria-label="switch candidate" value={candidate.id} onChange={(event) => onSelect(candidates.find((other) => other.id === event.target.value)!)}>
						{candidates.map((other) => <option key={other.id} value={other.id}>{other.name}</option>)}
					</select>
				</div>
				<div className="views" role="group" aria-label="view">
					<button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>map</button>
					<button type="button" aria-pressed={view === 'pdf'} onClick={() => setView('pdf')}>pdf</button>
				</div>
			</header>
			<div className="window">
				{view === 'pdf' ? <article className="report">the report on {candidate.name} appears here</article> : <CandidateList candidates={candidates} onSelect={onSelect} />}
			</div>
		</section>
	);
}
