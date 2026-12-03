import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { enroll } from './passkeys.ts';

function Security() {
	const [outcome, setOutcome] = useState<'recover' | 'failed'>();
	return (
		<>
			<h1>Create a passkey</h1>
			<p>{outcome === 'failed' ? 'The passkey could not be saved.' : undefined}</p>
			<p hidden={outcome !== 'recover'}>This page has expired. Verify again with <a href="/api/auth/oauth/google/recover">Google</a> or <a href="/api/auth/oauth/github/recover">GitHub</a> to create a new passkey.</p>
			<button type="button" onClick={async () => setOutcome(await enroll())}>Create a passkey</button>
		</>
	);
}

createRoot(document.querySelector('#root')!).render(<Security />);
