import { credentialJson, requestOptions } from './webauthn.ts';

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
