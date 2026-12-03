import { creationOptions, credentialJson, requestOptions } from './webauthn.ts';

// Passkey ceremonies run on the login-session cookie, not the bearer token; the browser adds the Origin header api checks.
function postJson(path: string, body: unknown): Promise<Response> {
	return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

// Returns false when api rejects the passkey; on success the browser leaves for the authorize redirect.
export async function signInWithPasskey(authorizeQuery: string): Promise<boolean> {
	const options = await (await postJson('/api/auth/passkeys/sign-in/options', {})).json();
	const credential = (await navigator.credentials.get({ publicKey: requestOptions(options) })) as PublicKeyCredential;
	const res = await postJson('/api/auth/passkeys/sign-in/verify', { response: credentialJson(credential), authorize: authorizeQuery });
	if (!res.ok) return false;
	location.assign((await res.json()).redirect);
	return true;
}

// Resolves to api's status: 204 saved, 403 when the login session is too old to add a passkey.
export async function registerPasskey(): Promise<number> {
	const options = await postJson('/api/auth/passkeys/register/options', {});
	if (!options.ok) return options.status;
	const credential = (await navigator.credentials.create({ publicKey: creationOptions(await options.json()) })) as PublicKeyCredential;
	return (await postJson('/api/auth/passkeys/register/verify', { response: credentialJson(credential) })).status;
}

// Runs on /app/security with the cookie session only: 204 → /app/, where boot leads to sign-in with the new passkey;
// 403 → the session is missing or stale, so offer re-verification with Google/GitHub.
export async function enroll(recover: HTMLElement, message: Element): Promise<void> {
	const status = await registerPasskey();
	if (status === 204) location.assign('/app/');
	else if (status === 403) recover.hidden = false;
	else message.textContent = 'The passkey could not be saved.';
}
