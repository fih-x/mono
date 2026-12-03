import { Checkbox } from '@base-ui/react/checkbox';
import { Input } from '@base-ui/react/input';
import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { getJson, SESSION } from './api.ts';
import { authorize, exchange } from './auth.ts';
import { historyMessages, noticeFor, sendChat } from './chat-stream.ts';
import { mountGlobe } from './globe-view.ts';
import { listProjects, projectChat, projectFor, type Project } from './projects.ts';
import { Projects } from './components/Projects.tsx';
import { CandidateList, CandidateView } from './components/Candidates.tsx';
import { Icon } from './components/Icon.tsx';
import { ChatStatus, Facts, Stage, Thread } from './components/Primitives.tsx';
import type { Attachment, Candidate, Message, SearchData } from './search.ts';

// What the search found: nothing until the search API (/api/search, /api/reports) is wired here. The stages say so instead of
// showing example data; the chat already searches the web through Claude.
const DATA: SearchData = {
	parsed: [],
	candidates: [],
	fuzzy: { intro: 'The fuzzy search is not connected yet. Ask Claude in the chat below: it searches the web.', results: [], sourcesIntro: '', sources: [] },
	deep: { intro: 'The deep search is not connected yet.', findings: [], outro: '' },
	reports: [],
};
const STAGES = ['Region and requirements', 'Fuzzy search', 'Deep search', 'Candidate'];
const LABELS = ['requirements', 'fuzzy search', 'deep search', 'candidate'];
const OVERLAY = document.querySelector('#overlay')!;
const STAGE_LABEL = document.querySelector('#stage')!;
const RAIL = document.querySelector('#rail')!;

function candidate(id: string): Candidate {
	return DATA.candidates.find((other) => other.id === id)!;
}

// The chat column: region and requirements, then the fuzzy and the deep search, then one candidate. #map, left of it, holds the globe.
function RegionPage({ project }: { project: Project }) {
	const [stage, setStage] = useState(0);
	const [region, setRegion] = useState(project.region);
	const [messages, setMessages] = useState<Message[][]>([HISTORY, [], [], []]);
	const [files, setFiles] = useState<Attachment[][]>([[], [], [], []]);
	const [sources, setSources] = useState(DATA.fuzzy.sources.map((source) => source.id));
	const [selected, setSelected] = useState<Candidate>();
	// Passages marked in candidate reports, for the chat to send along; each stays until removed.
	const [context, setContext] = useState<{ candidate: string; text: string }[]>([]);
	// The stage whose message waits for its reply, if any.
	const [pending, setPending] = useState<number>();
	const [notice, setNotice] = useState<string>();
	const current = selected === undefined ? stage : 3;
	const total = DATA.fuzzy.sources.filter((source) => sources.includes(source.id)).reduce((sum, source) => sum + source.price, 0);
	const told = messages[0]!.some((message) => message.role === 'user') || files[0]!.length > 0;
	// Edits the chat of one stage; replies keep streaming into the stage they were asked in.
	function update(at: number, edit: (list: Message[]) => Message[]) {
		setMessages((all) => all.map((list, index) => (index === at ? edit(list) : list)));
	}
	// Sends to Claude through /api/chat (one conversation across the stages); the first message carries the region.
	async function send(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const input = event.currentTarget.elements.namedItem('message') as HTMLTextAreaElement;
		const [at, text] = [current, input.value];
		const message = messages.every((list) => list.every((turn) => turn.role !== 'user')) && region !== '' ? `Region: ${region}\n\n${text}` : text;
		input.value = '';
		setPending(at);
		setNotice(undefined);
		update(at, (list) => [...list, { role: 'user', text }, { role: 'assistant', text: '' }]);
		let replied = false;
		const { stop } = await sendChat(project.id, message, (piece) => {
			replied = true;
			update(at, (list) => [...list.slice(0, -1), { role: 'assistant', text: list.at(-1)!.text + piece }]);
		});
		// The user's message stays; a reply that brought no text (refused for credits, failed) is dropped and its notice says why.
		if (!replied) update(at, (list) => list.slice(0, -1));
		setNotice(noticeFor(stop, replied));
		setPending(undefined);
	}
	function thread(index: number) {
		return <Thread messages={messages[index]!} files={files[index]!} onRemoveFile={(at) => setFiles(files.map((list, other) => other === index ? list.filter((_, file) => file !== at) : list))} />;
	}
	// Jumps to a stage from the rail; the last stage shows the candidate last looked at, or the first.
	function go(index: number) {
		setStage(Math.min(index, 2));
		setSelected(index === 3 ? selected ?? DATA.candidates[0] : undefined);
	}
	function open(id: string) {
		setStage(2);
		setSelected(candidate(id));
	}
	const summaries = [
		`${region.split(',')[0]} · ${DATA.parsed.length} requirements · ${files[0]!.length} files`,
		`${DATA.candidates.length} candidates · ${sources.length} APIs · CHF ${total} paid`,
		DATA.deep.findings.map((findings) => `${candidate(findings.candidate).index} ${findings.status}`).join(' · '),
	];
	const next = [
		{ hint: told ? `${DATA.parsed.length} requirements · ${files[0]!.length} files` : 'region and requirements', action: <button form="requirements" className="button primary">Continue to fuzzy search <Icon name="arrow-right" /></button> },
		{ hint: '', action: <button type="button" className="button primary" onClick={() => setStage(2)}>{total > 0 ? <>Pay CHF {total} and run deep search <Icon name="lock" /></> : <>Run deep search <Icon name="arrow-right" /></>}</button> },
		{ hint: '', action: DATA.candidates.length === 0 ? null : <button type="button" className="button primary" onClick={() => open(DATA.candidates[0]!.id)}>Open candidate {DATA.candidates[0]!.index} <Icon name="arrow-right" /></button> },
		{ hint: '', action: <button type="button" className="button outline" disabled>Download report <Icon name="file-text" /></button> },
	][current]!;
	return (
		<>
			<div className="body">
				<Stage number="01" title={STAGES[0]!} done={current > 0} summary={summaries[0]!}>
					<form id="requirements" className="stack" onSubmit={(event) => { event.preventDefault(); setStage(1); }}>
						<label htmlFor="region" className="label muted">Region</label>
						<Input id="region" className="input" value={region} onValueChange={setRegion} required />
						<p className="label muted">Requirements</p>
						<p>What does the site need? Size, access, utilities, zoning, budget, timeline. Write it out or attach briefs as PDF.</p>
						{thread(0)}
						{told && DATA.parsed.length > 0 ? <div className="card parsed"><p className="label muted">Parsed requirements</p><Facts facts={DATA.parsed} /></div> : null}
					</form>
				</Stage>
				{current < 1 ? null : (
					<Stage number="02" title={STAGES[1]!} done={current > 1} summary={summaries[1]!}>
						<p>{DATA.fuzzy.intro}</p>
						<ol className="cards">
							{DATA.fuzzy.results.map((result) => (
								<li key={result.candidate} className="card">
									<p className="head"><span className="label muted">{candidate(result.candidate).index}</span><span className="title">{candidate(result.candidate).name}</span><span className="badge outline">{candidate(result.candidate).score}</span></p>
									<p className="small muted">{result.description}</p>
									<p className="mono muted">{result.meta}</p>
								</li>
							))}
						</ol>
						{DATA.fuzzy.sources.length === 0 ? null : <p>{DATA.fuzzy.sourcesIntro}</p>}
						{DATA.fuzzy.sources.length === 0 ? null : <fieldset className="card apis">
							<legend className="visually-hidden">APIs for the deep search</legend>
							{DATA.fuzzy.sources.map((source) => (
								<label key={source.id} className="api">
									<Checkbox.Root className="checkbox" checked={sources.includes(source.id)} onCheckedChange={(checked) => setSources(checked ? [...sources, source.id] : sources.filter((id) => id !== source.id))}>
										<Checkbox.Indicator className="indicator"><Icon name="check" /></Checkbox.Indicator>
									</Checkbox.Root>
									<span className="title">{source.name}</span>
									<span className="small muted">{source.description}</span>
									<span className="mono">{source.price === 0 ? 'free' : `CHF ${source.price}`}</span>
								</label>
							))}
							<p className="total"><span>Total for paid APIs</span><span className="mono">CHF {total}</span></p>
						</fieldset>}
						{thread(1)}
					</Stage>
				)}
				{current < 2 ? null : (
					<Stage number="03" title={STAGES[2]!} done={current > 2} summary={summaries[2]!}>
						<p>{DATA.deep.intro}</p>
						<ol className="cards">
							{DATA.deep.findings.map((findings) => (
								<li key={findings.candidate}>
									<button type="button" className="card" onClick={() => open(findings.candidate)}>
										<span className="head"><span className="label muted">{candidate(findings.candidate).index}</span><span className="title">{candidate(findings.candidate).name}</span></span>
										<Facts facts={findings.facts} />
										<span className={findings.meetsAll ? 'badge' : 'badge outline'}>{findings.status}</span>
									</button>
								</li>
							))}
						</ol>
						<p>{DATA.deep.outro}</p>
						{thread(2)}
					</Stage>
				)}
				{selected === undefined ? null : (
					<Stage number="04" title={`Candidate ${selected.index} · ${selected.name}`} done={false} summary="">
						{thread(3)}
					</Stage>
				)}
			</div>
			<footer className="footer">
				<ChatStatus waiting={pending !== undefined && messages[pending]!.at(-1)!.text === ''} notice={notice} />
				<form className="composer" onSubmit={send}>
					{context.length > 0 ? (
						<ul className="context" aria-label="context for the chat">
							{context.map((item, index) => (
								<li key={index}>
									<blockquote>{item.text}</blockquote>
									<cite className="mono muted">{item.candidate}</cite>
									<button type="button" className="icon-button ghost" aria-label="remove from context" onClick={() => setContext(context.filter((_, other) => other !== index))}><Icon name="x" /></button>
								</li>
							))}
						</ul>
					) : null}
					<textarea name="message" aria-label="message" placeholder="Ask about the results, or add requirements…" rows={1} required onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form!.requestSubmit(); } }} />
					<div className="actions">
						<label className="icon-button ghost" aria-label="attach files">
							<Icon name="paperclip" />
							<input type="file" accept=".pdf,.txt,text/plain,application/pdf" multiple onChange={(event) => setFiles(files.map((list, index) => index === current ? [...list, ...event.target.files!] : list))} />
						</label>
						<span className="mono muted">text or pdf</span>
						<button className="button primary sm" disabled={pending !== undefined}>{pending !== undefined ? 'Waiting for Claude…' : <>Send <Icon name="arrow-right" /></>}</button>
					</div>
				</form>
				<div className="next"><span className="mono muted">{next.hint}</span>{next.action}</div>
			</footer>
			{createPortal(`0${current + 1} / 04 · ${LABELS[current]}`, STAGE_LABEL)}
			{createPortal(
				<ol className="stepper" aria-label="stages">
					{STAGES.map((title, index) => (
						<li key={title}>
							<button type="button" title={title} aria-current={index === current ? 'step' : undefined} className={index < current ? 'done' : undefined} disabled={index === 3 && DATA.candidates.length === 0} onClick={() => go(index)}>{index + 1}</button>
						</li>
					))}
				</ol>,
				RAIL,
			)}
			{createPortal(selected === undefined ? (current < 1 || DATA.candidates.length === 0 ? null : <CandidateList candidates={DATA.candidates} onSelect={(picked) => open(picked.id)} />) : <CandidateView candidate={selected} candidates={DATA.candidates} report={DATA.reports.find((report) => report.candidate === selected.id)} onSelect={setSelected} onClose={() => setSelected(undefined)} onQuote={(text) => setContext([...context, { candidate: selected.name, text }])} />, OVERLAY)}
		</>
	);
}

// Signed in only: without an authorization code the page goes to authorize, which comes back here with one; the region from
// the landing prompt rides along in the address.
const SIGNED_IN = new URLSearchParams(location.search).has('code');
if (SIGNED_IN) SESSION.token = await exchange();
else await authorize(undefined, location.pathname + location.search);
// ?region= starts a project, ?project= reopens one with its conversation so far; neither lists the projects.
const PROJECT = SIGNED_IN ? await projectFor(new URLSearchParams(location.search)) : undefined;
const HISTORY = PROJECT === undefined ? [] : historyMessages(await projectChat(PROJECT.id));
if (SIGNED_IN) createRoot(document.querySelector('#root')!).render(PROJECT === undefined ? <Projects projects={await listProjects()} /> : <RegionPage project={PROJECT} />);
// The globe in #map, under the candidate view; mounted after the page, so a slow GPU adapter does not hold up the chat.
const MAP = document.querySelector('#map')!;
const GLOBE = SIGNED_IN ? mountGlobe(MAP.appendChild(document.createElement('canvas'))) : undefined;
void GLOBE?.then((renderer) => renderer === undefined && (MAP.textContent = 'This globe needs a browser with WebGPU.'));
