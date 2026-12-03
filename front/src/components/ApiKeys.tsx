import { use, useState } from 'react';
import { createApiKey, revokeApiKey, type ApiKey } from '../api-keys.ts';

// The secret of a new key lives only in this component's state, so it is shown once and gone after a reload.
export function ApiKeys({ data }: { data: Promise<ApiKey[]> }) {
	const [keys, setKeys] = useState(use(data));
	const [created, setCreated] = useState<string>();
	const [failed, setFailed] = useState(false);
	async function create() {
		const key = await createApiKey();
		setFailed(key === undefined);
		if (key === undefined) return;
		setKeys([{ id: key.id, prefix: key.prefix, createdAt: key.createdAt }, ...keys]);
		setCreated(key.key);
	}
	async function revoke(id: string) {
		if (!confirm('Revoke this API key? Anything using it stops working.')) return;
		if (await revokeApiKey(id)) setKeys(keys.filter((key) => key.id !== id));
	}
	return (
		<>
			<h2 className="label muted">API keys</h2>
			<button type="button" className="button outline" onClick={create}>Create API key</button>
			{created === undefined ? null : <p>Copy this key now, it will not be shown again: <code className="mono">{created}</code></p>}
			{failed ? <p className="error">The API key could not be created.</p> : null}
			<ul>
				{keys.map((key) => (
					<li key={key.id} className="row">
						<code className="mono">{key.prefix}…</code><span className="muted">created {new Date(key.createdAt).toLocaleDateString()}</span>
						<button type="button" className="button sm outline danger" onClick={() => revoke(key.id)}>Revoke</button>
					</li>
				))}
			</ul>
		</>
	);
}
