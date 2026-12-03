const CLIENT_ID = 'front';
const PKCE_KEY = 'pkce';

function base64url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

// The region page and the globe keep their own document and token, so each is its own redirect URI (the globe's document
// alone allows the map tile host); every other page signs in through /app/callback.
const REGION_PATH = '/app/region';
const GLOBE_PATH = '/app/globe';

function redirectUri(): string {
	return `${location.origin}${location.pathname === REGION_PATH || location.pathname === GLOBE_PATH ? location.pathname : '/app/callback'}`;
}

export async function challengeFor(verifier: string): Promise<string> {
	return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export async function authorize(prompt?: 'login', returnTo = '/app/'): Promise<void> {
	const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
	const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
	// The hash names the /app/ view (e.g. #search); it rides along so the user returns to it after signing in.
	sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, returnTo, hash: location.hash }));
	const query = new URLSearchParams({ response_type: 'code', client_id: CLIENT_ID, redirect_uri: redirectUri(), code_challenge: await challengeFor(verifier), code_challenge_method: 'S256', state });
	if (prompt) query.set('prompt', prompt);
	location.assign(`/api/oauth/authorize?${query}`);
}

// Runs on /app/callback: checks state, trades the code for an access token, and puts the page authorize started from, plus the saved view hash, in the address bar.
export async function exchange(): Promise<string> {
	const params = new URLSearchParams(location.search);
	const { verifier, state, returnTo, hash } = JSON.parse(sessionStorage.getItem(PKCE_KEY)!);
	sessionStorage.removeItem(PKCE_KEY);
	history.replaceState(null, '', location.pathname === GLOBE_PATH ? GLOBE_PATH : `${returnTo}${hash}`);
	if (params.get('state') !== state || !params.has('code')) throw new Error('OAuth callback rejected');
	const res = await fetch('/api/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: params.get('code')!, redirect_uri: redirectUri(), client_id: CLIENT_ID, code_verifier: verifier }) });
	if (!res.ok) throw new Error(`Token request failed: ${res.status}`);
	return (await res.json()).access_token;
}
