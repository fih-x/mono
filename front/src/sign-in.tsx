import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { authorize } from './auth.ts';
import { signInWithPasskey } from './passkeys.ts';
import { signInError } from './sign-in-errors.ts';

// Without an authorize request in the query there is nothing to sign in to yet: authorize first, api sends the browser back here.
const QUERY = new URLSearchParams(location.search);
const ERROR = signInError(QUERY.get('error'));
if (ERROR === undefined && !QUERY.has('client_id')) await authorize();

function SignIn() {
	const [message, setMessage] = useState(ERROR);
	async function signIn() {
		if (!QUERY.has('client_id')) await authorize();
		else if (!(await signInWithPasskey(location.search.slice(1)))) setMessage('That passkey was not accepted.');
	}
	return (
		<>
			<h1>Sign in</h1>
			<p>{message}</p>
			<button type="button" onClick={signIn}>Sign in with a passkey</button>
			<p>No account? <a href="/app/sign-up">Sign up</a></p>
			<p>Lost your passkey? Verify again with <a href="/api/auth/oauth/google/recover">Google</a> or <a href="/api/auth/oauth/github/recover">GitHub</a> to create a new passkey.</p>
		</>
	);
}

createRoot(document.querySelector('#root')!).render(<SignIn />);
