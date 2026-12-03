import { authorize } from './auth.ts';
import { signInWithPasskey } from './passkeys.ts';

// Without an authorize request in the query there is nothing to sign in to yet: authorize first, api sends the browser back here.
const ERRORS: Record<string, string> = {
	account_exists: 'An account already exists for that sign-up. Sign in with your passkey.',
	provider_error: 'Sign-up with that provider did not complete. Please try again.',
};
const query = new URLSearchParams(location.search);
const message = document.querySelector('#message')!;
const error = ERRORS[String(query.get('error'))];
if (error !== undefined) message.textContent = error;
else if (!query.has('client_id')) await authorize();
document.querySelector('#passkey')!.addEventListener('click', async () => {
	if (!query.has('client_id')) await authorize();
	else if (!(await signInWithPasskey(location.search.slice(1)))) message.textContent = 'That passkey was not accepted.';
});
