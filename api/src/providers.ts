import { createHash, randomBytes } from 'node:crypto';

export type ProviderName = 'google';
type ProviderClient = { clientId: string; clientSecret: string; redirectUri: string };
type Profile = { subject: string; email: string };

const PROVIDERS = {
	google: {
		authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
		tokenUrl: 'https://oauth2.googleapis.com/token',
		scope: 'openid email',
	},
};

export function startAuthorization(provider: ProviderName, client: ProviderClient) {
	const state = randomBytes(32).toString('base64url');
	const verifier = randomBytes(32).toString('base64url');
	const url = new URL(PROVIDERS[provider].authorizeUrl);
	url.search = new URLSearchParams({
		response_type: 'code',
		client_id: client.clientId,
		redirect_uri: client.redirectUri,
		scope: PROVIDERS[provider].scope,
		state,
		code_challenge: createHash('sha256').update(verifier).digest('base64url'),
		code_challenge_method: 'S256',
	}).toString();
	return { url: url.href, state, verifier };
}

// Exchanges the code and returns the profile, or null when the provider refuses or has no verified email.
export async function fetchProfile(provider: ProviderName, client: ProviderClient, code: string, verifier: string): Promise<Profile | null> {
	const response = await fetch(PROVIDERS[provider].tokenUrl, {
		method: 'POST',
		headers: { accept: 'application/json' },
		body: new URLSearchParams({
			grant_type: 'authorization_code',
			code,
			redirect_uri: client.redirectUri,
			client_id: client.clientId,
			client_secret: client.clientSecret,
			code_verifier: verifier,
		}),
	});
	const token = (await response.json()) as { access_token?: string };
	if (token.access_token === undefined) return null;
	return googleProfile(token.access_token);
}

async function googleProfile(accessToken: string): Promise<Profile | null> {
	const info = (await getJson('https://openidconnect.googleapis.com/v1/userinfo', { authorization: `Bearer ${accessToken}` })) as { sub: string; email: string; email_verified: boolean };
	return info.email_verified ? { subject: info.sub, email: info.email } : null;
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
	const response = await fetch(url, { headers });
	if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
	return response.json();
}
