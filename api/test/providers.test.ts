import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mock, test } from 'node:test';
import { fetchProfile, startAuthorization } from '../src/providers.ts';

const CLIENT = { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://example.test/api/auth/oauth/google/callback', userAgent: 'example' };

test('authorization URL carries state and an S256 challenge of the verifier', () => {
	const { url, state, verifier } = startAuthorization('google', CLIENT);
	const params = new URL(url).searchParams;
	assert.equal(params.get('state'), state);
	assert.equal(params.get('code_challenge_method'), 'S256');
	assert.equal(params.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
	assert.equal(params.get('redirect_uri'), CLIENT.redirectUri);
});

// Answers the token endpoint with an access token and each userinfo URL with its canned body.
function fakeProvider(bodies: Record<string, unknown>) {
	const requests: { url: string; body: string; userAgent: unknown }[] = [];
	mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
		requests.push({ url, body: String(init.body), userAgent: (init.headers as Record<string, string>)['user-agent'] });
		return Response.json(bodies[url] ?? { access_token: 'provider-token' });
	});
	return requests;
}

test('only a verified provider email yields a profile', async () => {
	const requests = fakeProvider({ 'https://openidconnect.googleapis.com/v1/userinfo': { sub: 'g1', email: 'a@x.test', email_verified: true } });
	assert.deepEqual(await fetchProfile('google', CLIENT, 'code', 'verifier'), { subject: 'g1', email: 'a@x.test' });
	assert.match(requests[0]?.body ?? '', /code_verifier=verifier/);
	fakeProvider({ 'https://openidconnect.googleapis.com/v1/userinfo': { sub: 'g1', email: 'a@x.test', email_verified: false } });
	assert.equal(await fetchProfile('google', CLIENT, 'code', 'verifier'), null);
	const emails = [{ email: 'old@x.test', primary: false, verified: true }, { email: 'b@x.test', primary: true, verified: false }];
	fakeProvider({ 'https://api.github.com/user': { id: 42 }, 'https://api.github.com/user/emails': emails });
	assert.equal(await fetchProfile('github', CLIENT, 'code', 'verifier'), null);
	const github = fakeProvider({ 'https://api.github.com/user': { id: 42 }, 'https://api.github.com/user/emails': [{ ...emails[1], verified: true }] });
	assert.deepEqual(await fetchProfile('github', CLIENT, 'code', 'verifier'), { subject: '42', email: 'b@x.test' });
	assert.deepEqual(github.slice(1).map((request) => request.userAgent), ['example', 'example']);
});
