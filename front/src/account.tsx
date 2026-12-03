import { Suspense, use, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { deleteAccount, rename, signOut } from './actions.ts';
import { api, SESSION } from './api.ts';
import { exchange } from './auth.ts';
import { checkout, CreditsBoundary, loadCredits, type CreditsData } from './credits.ts';

interface Account {
	email: string;
	name: string | null;
	createdAt: string;
	identities: { provider: string; createdAt: string }[];
	passkeys: { id: string; createdAt: string; lastUsedAt: string | null }[];
}

// Fetched before React mounts, so the account renders without effects or Suspense.
SESSION.token = await exchange();
const ACCOUNT: Account = await (await api('GET', '/api/account')).json();
// Credits load while the page renders and show up under Suspense.
const CREDITS = loadCredits();

function date(iso: string): string {
	return new Date(iso).toLocaleDateString();
}

function Credits({ data }: { data: Promise<CreditsData> }) {
	const { balance, products } = use(data);
	return (
		<>
			<h2>Credits</h2>
			<p>Balance: <span>{balance}</span></p>
			<ul>{products.map((product) => <li key={product.product_id}><button type="button" onClick={() => checkout(product.product_id)}>Buy {product.credits} credits</button></li>)}</ul>
		</>
	);
}

function AccountPage() {
	const [name, setName] = useState(ACCOUNT.name);
	const [draft, setDraft] = useState(ACCOUNT.name ?? '');
	const [passkeys, setPasskeys] = useState(ACCOUNT.passkeys);
	const [lastPasskey, setLastPasskey] = useState<string>();
	async function save(event: FormEvent) {
		event.preventDefault();
		const saved = await rename(draft);
		if (saved !== undefined) setName(saved);
	}
	async function remove(id: string) {
		if (!confirm('Remove this passkey?')) return;
		const res = await api('DELETE', `/api/account/passkeys/${encodeURIComponent(id)}`);
		if (res.status === 204) setPasskeys(passkeys.filter((passkey) => passkey.id !== id));
		if (res.status === 409) setLastPasskey(id);
	}
	return (
		<>
			<h1>Account</h1>
			<dl>
				<dt>Name</dt><dd>{name}</dd>
				<dt>Email</dt><dd>{ACCOUNT.email}</dd>
				<dt>Member since</dt><dd>{date(ACCOUNT.createdAt)}</dd>
			</dl>
			<CreditsBoundary><Suspense><Credits data={CREDITS} /></Suspense></CreditsBoundary>
			<h2>Linked identities</h2>
			<ul>{ACCOUNT.identities.map((identity) => <li key={identity.provider}>{identity.provider}, linked {date(identity.createdAt)}</li>)}</ul>
			<h2>Passkeys</h2>
			<ul>
				{passkeys.map((passkey) => (
					<li key={passkey.id}>
						Created {date(passkey.createdAt)}, last used {passkey.lastUsedAt === null ? 'never' : date(passkey.lastUsedAt)}{' '}
						<button type="button" className="secondary" onClick={() => remove(passkey.id)}>Remove</button>
						{lastPasskey === passkey.id ? ' Your last passkey cannot be removed.' : null}
					</li>
				))}
			</ul>
			<a href="/app/security">Add a passkey</a>
			<h2>Edit profile</h2>
			<form onSubmit={save}>
				<label>Name <input name="name" maxLength={64} required value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
				<button>Save</button>
			</form>
			<button type="button" className="danger" onClick={deleteAccount}>Delete account</button>
			<button type="button" onClick={signOut}>Sign out</button>
		</>
	);
}

createRoot(document.querySelector('#root')!).render(<AccountPage />);
