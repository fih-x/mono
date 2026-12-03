import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { authorize, challengeFor, exchange } from '../src/auth.ts';

const STORE = new Map<string, string>();
const LOCAL = new Map<string, string>();
const REQUESTS: { url: string; body: URLSearchParams }[] = [];
const PAGE = { origin: 'http://localhost:8020', pathname: '/app/', search: '', hash: '', assigned: '', replaced: '' };

beforeEach(() => {
	STORE.clear();
	LOCAL.clear();
	REQUESTS.length = 0;
	PAGE.pathname = '/app/';
	Object.assign(globalThis, {
		location: { origin: PAGE.origin, get pathname() { return PAGE.pathname; }, get search() { return PAGE.search; }, get hash() { return PAGE.hash; }, assign: (url: string) => (PAGE.assigned = url) },
		sessionStorage: { getItem: (key: string) => STORE.get(key) ?? null, setItem: (key: string, value: string) => STORE.set(key, value), removeItem: (key: string) => STORE.delete(key) },
		localStorage: { setItem: (key: string, value: string) => LOCAL.set(key, value) },
		history: { replaceState: (_state: unknown, _title: string, url: string) => (PAGE.replaced = url) },
		fetch: async (url: string, init: { body: URLSearchParams }) => (REQUESTS.push({ url, body: init.body }), Response.json({ access_token: 'token' })),
	});
});

test('S256 challenge matches RFC 7636 appendix B', async () => {
	assert.equal(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('callback with the stored state trades the code with the stored verifier', async () => {
	await authorize();
	const sent = new URL(PAGE.assigned, PAGE.origin).searchParams;
	PAGE.search = `?code=c&state=${sent.get('state')}`;
	assert.equal(await exchange(), 'token');
	assert.deepEqual([STORE.size, LOCAL.size], [0, 0]);
	assert.equal(REQUESTS[0]!.url, '/api/oauth/token');
	assert.equal(await challengeFor(REQUESTS[0]!.body.get('code_verifier')!), sent.get('code_challenge'));
	assert.equal(REQUESTS[0]!.body.get('redirect_uri'), 'http://localhost:8020/app/callback');
});

test('callback with a foreign state sends no token request', async () => {
	await authorize();
	PAGE.search = '?code=c&state=forged';
	await assert.rejects(exchange());
	assert.equal(REQUESTS.length, 0);
});

test('callback puts the page authorize started from in the address bar, /app/ by default', async () => {
	await authorize(undefined, '/app/chat');
	PAGE.search = `?code=c&state=${new URL(PAGE.assigned, PAGE.origin).searchParams.get('state')}`;
	await exchange();
	assert.equal(PAGE.replaced, '/app/chat');
	await authorize();
	PAGE.search = `?code=c&state=${new URL(PAGE.assigned, PAGE.origin).searchParams.get('state')}`;
	await exchange();
	assert.equal(PAGE.replaced, '/app/');
});

test('the region page signs in with itself as redirect URI and returns to its region', async () => {
	PAGE.pathname = '/app/region';
	await authorize(undefined, '/app/region?region=Bern');
	const sent = new URL(PAGE.assigned, PAGE.origin).searchParams;
	assert.equal(sent.get('redirect_uri'), 'http://localhost:8020/app/region');
	PAGE.search = `?code=c&state=${sent.get('state')}`;
	await exchange();
	assert.equal(REQUESTS[0]!.body.get('redirect_uri'), 'http://localhost:8020/app/region');
	assert.equal(PAGE.replaced, '/app/region?region=Bern');
});

test('the view hash survives the authorize round trip', async () => {
	PAGE.pathname = '/app/';
	PAGE.hash = '#search';
	await authorize();
	PAGE.hash = '';
	PAGE.search = `?code=c&state=${new URL(PAGE.assigned, PAGE.origin).searchParams.get('state')}`;
	await exchange();
	assert.equal(PAGE.replaced, '/app/#search');
});
