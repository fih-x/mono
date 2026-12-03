import { Suspense, use, useState, useSyncExternalStore, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { deleteAccount, rename, signOut } from './actions.ts';
import { getJson } from './api.ts';
import type { ApiKey } from './api-keys.ts';
import { ApiKeys } from './components/ApiKeys.tsx';
import { ReportList, ReportView } from './components/Reports.tsx';
import { Search } from './components/Search.tsx';
import { checkout, PAID, SectionBoundary, type CreditsData } from './credits.ts';
import { loadView } from './views.ts';

interface Account {
	email: string;
	name: string | null;
	createdAt: string;
	identities: { provider: string; createdAt: string }[];
}

// Fetched before React mounts, so the account renders without effects or Suspense.
// Searching happens on the region page; the old search view sends its visitors there.
if (location.hash === '#search') location.replace('/app/region');
// The account view wears the region page's design (region.css); the chat on the same callback page keeps style.css.
document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')!.href = '/app/region.css';
document.body.className = 'account';
const ACCOUNT = await getJson<Account>('/api/account');

function date(iso: string): string {
	return new Date(iso).toLocaleDateString();
}

function Credits({ data }: { data: Promise<CreditsData> }) {
	const { balance, products } = use(data);
	const paid = useSyncExternalStore((onChange) => (PAID.listeners.add(onChange), () => PAID.listeners.delete(onChange)), () => PAID.balance);
	const [pending, setPending] = useState(false);
	const [failed, setFailed] = useState(false);
	// The button stays disabled while the checkout starts, and through the navigation when it succeeds.
	async function buy(productId: string) {
		setPending(true);
		setFailed(false);
		if (await checkout(productId)) return;
		setPending(false);
		setFailed(true);
	}
	return (
		<>
			<h2 id="credits" className="label muted">Credits</h2>
			<p>Balance: <span className="mono">{paid ?? balance}</span></p>
			{location.hash.startsWith('#credits?paid') ? <p className="notice">Payment received; credits appear when Creem confirms.</p> : null}
			<ul className="row">{products.map((product) => <li key={product.product_id}><button type="button" className="button outline" disabled={pending} onClick={() => buy(product.product_id)}>Buy {product.credits} credits</button></li>)}</ul>
			{failed ? <p className="error">Checkout could not be started. Please try again later.</p> : null}
		</>
	);
}

// Credits and API keys load on every entry into the account view and show up under Suspense.
function AccountPage({ credits, apiKeys }: { credits: Promise<CreditsData>; apiKeys: Promise<ApiKey[]> }) {
	const [name, setName] = useState(ACCOUNT.name);
	const [draft, setDraft] = useState(ACCOUNT.name ?? '');
	async function save(event: FormEvent) {
		event.preventDefault();
		const saved = await rename(draft);
		if (saved !== undefined) setName(saved);
	}
	return (
		<>
			<h1>Account</h1>
			<section className="card">
				<dl className="facts">
					<div><dt className="muted">Name</dt><dd>{name}</dd></div>
					<div><dt className="muted">Email</dt><dd>{ACCOUNT.email}</dd></div>
					<div><dt className="muted">Member since</dt><dd>{date(ACCOUNT.createdAt)}</dd></div>
				</dl>
			</section>
			<section className="card"><SectionBoundary><Suspense><Credits data={credits} /></Suspense></SectionBoundary></section>
			<section className="card">
				<h2 className="label muted">Linked identities</h2>
				<ul>{ACCOUNT.identities.map((identity) => <li key={identity.provider}>{identity.provider}, linked {date(identity.createdAt)}</li>)}</ul>
			</section>
			<section className="card"><SectionBoundary><Suspense><ApiKeys data={apiKeys} /></Suspense></SectionBoundary></section>
			<section className="card">
				<h2 className="label muted">Edit profile</h2>
				<form className="row" onSubmit={save}>
					<input className="input" name="name" aria-label="Name" maxLength={64} required value={draft} onChange={(event) => setDraft(event.target.value)} />
					<button className="button primary">Save</button>
				</form>
			</section>
			<div className="row">
				<button type="button" className="button outline" onClick={signOut}>Sign out</button>
				<button type="button" className="button outline danger" onClick={deleteAccount}>Delete account</button>
			</div>
		</>
	);
}

function subscribe(onChange: () => void): () => void {
	addEventListener('hashchange', onChange);
	return () => removeEventListener('hashchange', onChange);
}

// The URL hash picks the view, so the in-memory token survives switching between them.
function App() {
	const hash = useSyncExternalStore(subscribe, () => location.hash);
	const view = loadView(hash);
	return (
		<>
			<header className="top">
				<nav className="row"><a className="button sm secondary" href="#">Account</a><a className="button sm secondary" href="/app/region">Search</a><a className="button sm secondary" href="#reports">Reports</a></nav>
			</header>
			<SectionBoundary key={hash}>
				<Suspense>
					{view.name === 'search' ? <Search />
						: view.name === 'reports' ? <ReportList data={view.reports} />
						: view.name === 'report' ? <ReportView data={view.report} />
						: <AccountPage credits={view.credits} apiKeys={view.apiKeys} />}
				</Suspense>
			</SectionBoundary>
		</>
	);
}

createRoot(document.querySelector('#root')!).render(<App />);
