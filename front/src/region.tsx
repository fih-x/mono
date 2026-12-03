import { Input } from '@base-ui/react/input';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { getJson, SESSION } from './api.ts';
import { authorize, exchange } from './auth.ts';
import { historyMessages, noticeFor, sendChat, startOpening } from './chat-stream.ts';
import { boundsView, DEMO_HEATMAPS, placesOf, type Place } from './globe-data.ts';
import { mountGlobe } from './globe-view.ts';
import { chatPath, createProject, listProjects, projectHref } from './projects.ts';
import { replyObjects } from './components/Answer.tsx';
import { CandidateList, CandidateView } from './components/Candidates.tsx';
import { PinCard } from './components/PinCard.tsx';
import { Icon } from './components/Icon.tsx';
import { Deep, type DeepState } from './components/Deep.tsx';
import { Fuzzy, type FuzzyState } from './components/Fuzzy.tsx';
import { ChatStatus, Facts, Stage, Thread } from './components/Primitives.tsx';
import { buy, newOrder, quote, search, type Order } from './reports.ts';
import type { Attachment, Candidate, Message, SearchData } from './search.ts';

// The fuzzy search is live (Keenable web results and the data sources Claude ranked), and so is the deep search (one paid
// report on the picked sources); parsed requirements, candidates and site reports have no backend yet and stay empty.
const DATA: SearchData = {
	parsed: [],
	candidates: [],
	reports: [],
};
const QUOTES = { latest: 0 };
const STAGES = ['Your brief', 'Initial search', 'Extended site research', 'Site report'];
const OVERLAY = document.querySelector('#overlay')!;
const CREDITS = document.querySelector('#credits')!;
const RAIL = document.querySelector('#rail')!;

function candidate(id: string): Candidate {
	return DATA.candidates.find((other) => other.id === id)!;
}

// Credits in thousands split by a space, as in the design: 1 240 credits.
function credits(count: number | string): string {
	return `${String(count).replace(/\B(?=(\d{3})+$)/g, ' ')} credits`;
}

async function balance(): Promise<string> {
	return (await getJson<{ balance: string }>('/api/credits/balance')).balance;
}

// The globe follows the reply as it streams: each new fly_to object moves the camera to its place, each heatmap object (its
// grid, or one of the demo datasets) replaces the heatmap, NW corner upper left, SE lower right. Returns the objects seen.
function follow(text: string, shown: number): number {
	const objects = (replyObjects(text) ?? []) as Record<string, unknown>[];
	const corner = (point: unknown) => [Number((point as { Longitude?: unknown })?.Longitude), Number((point as { Latitude?: unknown })?.Latitude)] as [number, number];
	for (const object of objects.slice(shown)) void GLOBE?.then((globe) => {
		const [lon, lat, scale] = [Number(object.Longitude), Number(object.Latitude), String(object.scale)];
		if (globe !== undefined && object.type === 'fly_to' && Number.isFinite(lon) && Number.isFinite(lat) && ['continent', 'country', 'city', 'building'].includes(scale)) globe.flyTo({ lon, lat, scale: scale as 'city' });
		const grid = Array.isArray(object.image) ? (object.image as number[][]) : DEMO_HEATMAPS[String(object.dataset)];
		const [northWest, southEast] = [corner(object.northwest), corner(object.southeast)];
		if (globe !== undefined && object.type === 'heatmap' && Array.isArray(grid) && [...northWest, ...southEast].every(Number.isFinite)) void globe.showHeatmap(grid, northWest, southEast);
	});
	// The reply's places become the pins as they stream in; a clicked pin opens its card beside it.
	const places = placesOf(objects);
	if (places.length > placesOf(objects.slice(0, shown)).length) void GLOBE?.then((globe) => globe?.showPins(places, card));
	return objects.length;
}

// A reply with places but no fly_to of its own ends with the globe showing all of them.
function frame(text: string) {
	const objects = (replyObjects(text) ?? []) as Record<string, unknown>[];
	const places = placesOf(objects);
	if (places.length > 0 && !objects.some((object) => object.type === 'fly_to')) void GLOBE?.then((globe) => globe?.flyTo(boundsView(places)));
}

// The card of a clicked pin, beside it on the globe; a click beside every pin closes it.
function card(place: Place | undefined, x: number, y: number) {
	CARD.render(place === undefined ? null : <PinCard fields={place.fields} x={x} y={y} onClose={() => CARD.render(null)} />);
}

// The chat column: region and requirements, then the fuzzy and the deep search, then one candidate. #map, left of it, holds the globe.
function RegionPage() {
	const [stage, setStage] = useState(0);
	// The furthest stage opened: earlier ones open again from their rows or the rail, with their chat as it was.
	const [reached, setReached] = useState(0);
	const [credit, setCredit] = useState(BALANCE);
	const [region, setRegion] = useState(new URLSearchParams(location.search).get('region') ?? '');
	const [messages, setMessages] = useState<Message[][]>([HISTORY, [], [], []]);
	const [files, setFiles] = useState<Attachment[][]>([[], [], [], []]);
	const [fuzzy, setFuzzy] = useState<FuzzyState>();
	const [query, setQuery] = useState('');
	const [sources, setSources] = useState<string[]>([]);
	const [total, setTotal] = useState<number>();
	const [deep, setDeep] = useState<DeepState>('idle');
	// The confirmed order; a retry after no answer repeats it with the same idempotency key, so it is charged at most once.
	const [order, setOrder] = useState<Order>();
	const [selected, setSelected] = useState<Candidate>();
	// Passages marked in candidate reports, for the chat to send along; each stays until removed.
	const [context, setContext] = useState<{ candidate: string; text: string }[]>([]);
	// The stage whose message waits for its reply, if any.
	const [pending, setPending] = useState<number>();
	const [notice, setNotice] = useState<string>();
	const opening = useSyncExternalStore(subscribeOpening, () => OPENING?.turns ?? NO_TURNS);
	const current = selected === undefined ? stage : 3;
	const told = opening.length > 0 || messages[0]!.some((message) => message.role === 'user') || files[0]!.length > 0;
	// Edits the chat of one stage; replies keep streaming into the stage they were asked in.
	function update(at: number, edit: (list: Message[]) => Message[]) {
		setMessages((all) => all.map((list, index) => (index === at ? edit(list) : list)));
	}
	// Sends to Claude through /api/chat (one conversation across the stages); the first message carries the region.
	async function send(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const input = event.currentTarget.elements.namedItem('message') as HTMLTextAreaElement;
		const [at, text] = [current, input.value];
		const message = opening.length === 0 && messages.every((list) => list.every((turn) => turn.role !== 'user')) && region !== '' ? `Region: ${region}\n\n${text}` : text;
		input.value = '';
		setPending(at);
		setNotice(undefined);
		update(at, (list) => [...list, { role: 'user', text }, { role: 'assistant', text: '' }]);
		let replied = false;
		const reply = { text: '', shown: 0 };
		const { stop } = await sendChat(CHAT, message, (piece) => {
			replied = true;
			reply.text += piece;
			reply.shown = follow(reply.text, reply.shown);
			update(at, (list) => [...list.slice(0, -1), { role: 'assistant', text: list.at(-1)!.text + piece }]);
		});
		frame(reply.text);
		// The user's message stays; a reply that brought no text (refused for credits, failed) is dropped and its notice says why.
		if (!replied) update(at, (list) => list.slice(0, -1));
		setNotice(noticeFor(stop, replied));
		setPending(undefined);
		setCredit(await balance());
	}
	// This visit's requirements: the user's messages in stage 1 after the kept history, so earlier sessions stay out of the search.
	const requirements = messages[0]!.slice(HISTORY.length).filter((message) => message.role === 'user').map((message) => message.text);
	// The free fuzzy search (/api/search); the query shows in the stage and can be edited and run again.
	async function runFuzzy(query: string) {
		show(1);
		setQuery(query);
		setFuzzy('searching');
		void pick([]);
		const answer = await search(query);
		setFuzzy(answer === undefined ? 'failed' : { query, results: answer.results, sources: answer.candidates });
	}
	// One report fetches all picked sources, so the selection is quoted as a whole (cost + 30 %, at least 50 credits); only the
	// latest pick's quote is shown.
	async function pick(urls: string[]) {
		setSources(urls);
		setTotal(undefined);
		const ticket = ++QUOTES.latest;
		const price = typeof fuzzy === 'object' && urls.length > 0 ? await quote(fuzzy.query, urls) : undefined;
		if (ticket === QUOTES.latest) setTotal(price);
	}
	// The deep search (/api/reports): debits the confirmed price, writes the report and refunds it when that fails. A changed
	// price waits for a new confirmation; too few credits leave for the credits section (buy).
	async function runDeep(next: Order) {
		show(2);
		setOrder(next);
		setDeep('running');
		setDeep((await buy(next)) ?? 'unavailable');
	}
	function thread(index: number) {
		// The landing query and its reply follow the stored history in the first stage.
		const lines = index === 0 ? [...messages[0]!.slice(0, HISTORY.length), ...opening, ...messages[0]!.slice(HISTORY.length)] : messages[index]!;
		return <Thread messages={lines} files={files[index]!} onRemoveFile={(at) => setFiles(files.map((list, other) => other === index ? list.filter((_, file) => file !== at) : list))} />;
	}
	function show(index: number, picked?: Candidate) {
		setStage(Math.min(index, 2));
		setSelected(picked);
		setReached(Math.max(reached, index));
	}
	// Jumps to a stage from the rail or its row; the last stage shows the candidate last looked at, or the first.
	function go(index: number) {
		show(index, index === 3 ? selected ?? DATA.candidates[0] : undefined);
	}
	function open(id: string) {
		show(3, candidate(id));
	}
	const report = selected === undefined ? undefined : DATA.reports.find((other) => other.candidate === selected.id);
	const summaries = [
		`${region.split(',')[0]} · ${requirements.length} needs · ${files[0]!.length} files`,
		`${typeof fuzzy === 'object' ? fuzzy.results.length : 0} results · ${sources.length} sources${total === undefined ? '' : ` · ${credits(total)} quoted`}`,
		typeof deep === 'object' && 'status' in deep ? `${deep.sources.length} sources · ${deep.status} · ${credits(deep.price)}` : '',
	];
	const next = current < reached ? { hint: `Editing ${STAGES[current]!.toLowerCase()} re-runs the stages after it`, action: <button type="button" className="button primary" onClick={() => go(reached)}>Back to 0{reached + 1} · {STAGES[reached]!.toLowerCase()} <Icon name="arrow-right" /></button> } : [
		{ hint: told ? `${requirements.length} needs · ${files[0]!.length} files` : 'region and brief', action: <button form="requirements" className="button primary">Start the initial search <Icon name="arrow-right" /></button> },
		{ hint: total === undefined ? '' : `${credits(total)} quoted · ${credits(Number(credit) - total)} left after`, action: <button type="button" className="button primary" disabled={typeof fuzzy !== 'object' || sources.length === 0 || total === undefined || deep === 'running'} onClick={() => void runDeep(newOrder(typeof fuzzy === 'object' ? fuzzy.query : query, sources, total!))}>Run extended site research <Icon name="arrow-right" /></button> },
		{ hint: '', action: DATA.candidates.length === 0 ? null : <button type="button" className="button primary" onClick={() => open(DATA.candidates[0]!.id)}>Open site {DATA.candidates[0]!.index} <Icon name="arrow-right" /></button> },
		{ hint: '', action: report === undefined ? <button type="button" className="button outline" disabled>Download .md <Icon name="download" /></button> : <a className="button outline" download={`${selected!.name}.md`} href={`data:text/markdown;charset=utf-8,${encodeURIComponent(report.markdown)}`}>Download .md <Icon name="download" /></a> },
	][current]!;
	return (
		<>
			<div className="body">
				<Stage number="01" title={STAGES[0]!} done={current > 0} summary={summaries[0]!} onOpen={() => go(0)}>
					<form id="requirements" className="stack" onSubmit={(event) => { event.preventDefault(); void runFuzzy([region, ...requirements].join('. ').slice(0, 500)); }}>
						<label htmlFor="region" className="label muted">Region</label>
						<Input id="region" className="input" value={region} onValueChange={setRegion} required />
						<p>Where should the site be, and what does it need? Size, access, power, zoning, budget, timeline. Write it out or attach briefs as PDF.</p>
						{thread(0)}
						{EARLIER.length === 0 ? null : (
							<nav className="stack" aria-label="earlier projects">
								<p className="label muted">Earlier projects</p>
								<ul>{EARLIER.map((project) => <li key={project.id}><a href={projectHref(project)}>{project.region}</a> <span className="mono muted">{new Date(project.createdAt).toLocaleDateString()}</span></li>)}</ul>
							</nav>
						)}
						{told && DATA.parsed.length > 0 ? <div className="card"><p className="label">What I understood</p><Facts facts={DATA.parsed} /></div> : null}
					</form>
				</Stage>
				{current < 1 ? null : (
					<Stage number="02" title={STAGES[1]!} done={current > 1} summary={summaries[1]!} onOpen={() => go(1)}>
						<form className="stack" onSubmit={(event) => { event.preventDefault(); void runFuzzy(query); }}>
							<label htmlFor="query" className="label muted">Search query</label>
							<Input id="query" className="input" value={query} onValueChange={setQuery} maxLength={500} required />
							<button className="button outline sm" disabled={fuzzy === 'searching'}>Search again</button>
						</form>
						<Fuzzy found={fuzzy ?? 'searching'} picked={sources} total={total} onPick={(urls) => void pick(urls)} />
						{thread(1)}
					</Stage>
				)}
				{current < 2 ? null : (
					<Stage number="03" title={STAGES[2]!} done={current > 2} summary={summaries[2]!} onOpen={() => go(2)}>
						<Deep state={deep} sources={sources.length} onRetry={() => void runDeep(order!)} onConfirm={(price) => void runDeep(newOrder(order!.query, order!.urls, price))} />
						{thread(2)}
					</Stage>
				)}
				{selected === undefined ? null : (
					<Stage number="04" title={STAGES[3]!} done={false} summary="">
						{thread(3)}
					</Stage>
				)}
			</div>
			<footer className="footer">
				<ChatStatus waiting={(pending !== undefined && messages[pending]!.at(-1)!.text === '') || opening.at(-1)?.text === ''} notice={notice ?? (OPENING?.stop === undefined ? undefined : noticeFor(OPENING.stop, opening.length > 1))} />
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
					<textarea name="message" aria-label="message" placeholder="Ask anything, or add to your brief" rows={1} required onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form!.requestSubmit(); } }} />
					<div className="actions">
						<label className="icon-button ghost" aria-label="attach files">
							<Icon name="paperclip" />
							<input type="file" accept=".pdf,.txt,text/plain,application/pdf" multiple onChange={(event) => setFiles(files.map((list, index) => index === current ? [...list, ...event.target.files!] : list))} />
						</label>
						<span className="label muted">{pending !== undefined ? 'Waiting for Claude…' : 'text or pdf'}</span>
						<button className="icon-button primary" aria-label="send" disabled={pending !== undefined}><Icon name="arrow-up" /></button>
					</div>
				</form>
				<div className="next"><span className="label muted">{next.hint}</span>{next.action}</div>
			</footer>
			{createPortal(<><Icon name="coins" />{credits(credit)}</>, CREDITS)}
			{createPortal(
				<ol className="stepper" aria-label="stages">
					{STAGES.map((title, index) => (
						<li key={title}>
							<button type="button" title={title} aria-current={index === current ? 'step' : undefined} className={index <= reached ? 'done' : undefined} disabled={index > reached} onClick={() => go(index)}>0{index + 1}</button>
						</li>
					))}
				</ol>,
				RAIL,
			)}
			{createPortal(selected === undefined ? (current < 1 || DATA.candidates.length === 0 ? null : <CandidateList candidates={DATA.candidates} onSelect={(picked) => open(picked.id)} />) : <CandidateView candidate={selected} candidates={DATA.candidates} report={report} onSelect={setSelected} onClose={() => setSelected(undefined)} onQuote={(text) => setContext([...context, { candidate: selected.name, text }])} />, OVERLAY)}
		</>
	);
}

// Signed in only: without an authorization code the page goes to authorize, which comes back here with one; the region from
// the landing prompt rides along in the address.
const SIGNED_IN = new URLSearchParams(location.search).has('code');
if (SIGNED_IN) SESSION.token = await exchange();
else await authorize(undefined, location.pathname + location.search);
// A new query from the landing page (new=1) starts a project for its region; the flag leaves the address and the project's id
// takes its place, so a reload reopens that project instead of starting another. ?project= picks the conversation; without
// it api holds the newest project's.
const QUERY = new URLSearchParams(location.search);
const STARTED = SIGNED_IN && QUERY.has('new') ? await createProject(QUERY.get('region') ?? '') : undefined;
if (SIGNED_IN && QUERY.has('new')) {
	QUERY.delete('new');
	if (STARTED !== undefined) QUERY.set('project', STARTED.id);
	history.replaceState(null, '', `${location.pathname}?${QUERY}`);
}
const CHAT = chatPath(QUERY.get('project'));
// The conversation is kept on the server and shared with the chat page: it opens with what was said so far.
const HISTORY = SIGNED_IN ? historyMessages(await getJson<{ role: Message['role']; content: string }[]>(CHAT)) : [];
// The account's other projects, newest first, a few of them to go back to.
const EARLIER = SIGNED_IN ? (await listProjects()).filter((project) => project.id !== QUERY.get('project')).slice(0, 5) : [];
const BALANCE = SIGNED_IN ? await balance() : '0';
// The landing query is the fresh conversation's first message, sent once as the page opens: the flag has left the address, so a
// reload does not send it again.
const OPENING = STARTED === undefined ? undefined : startOpening(CHAT, STARTED.region);
// Its reply drives the globe like a typed one: places fly and pin as they stream, and a reply with places but no fly_to frames
// them when it ends.
let openingShown = 0;
OPENING?.listeners.add(() => {
	openingShown = follow(OPENING.turns[1]?.text ?? '', openingShown);
	if (OPENING.stop !== undefined) frame(OPENING.turns[1]?.text ?? '');
});
const NO_TURNS: Message[] = [];
function subscribeOpening(listener: () => void) {
	OPENING?.listeners.add(listener);
	return () => OPENING?.listeners.delete(listener);
}
if (SIGNED_IN) createRoot(document.querySelector('#root')!).render(<RegionPage />);
// The globe in #map, under the candidate view; mounted after the page, so a slow GPU adapter does not hold up the chat.
const MAP = document.querySelector('#map')!;
const GLOBE = SIGNED_IN ? mountGlobe(MAP.appendChild(document.createElement('canvas'))) : undefined;
void GLOBE?.then((renderer) => renderer === undefined && (MAP.textContent = 'This globe needs a browser with WebGPU.'));
const CARD = createRoot(MAP.appendChild(document.createElement('div')));
