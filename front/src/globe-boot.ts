import { SESSION } from './api.ts';
import { authorize, exchange } from './auth.ts';

// Signed in only: without an authorization code the page goes to authorize (and on to sign-in without a session); the
// globe starts only once the token exchange has succeeded.
export async function bootGlobe(start: () => void): Promise<void> {
	if (!new URLSearchParams(location.search).has('code')) return authorize();
	SESSION.token = await exchange();
	start();
}
