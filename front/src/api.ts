import { authorize } from './auth.ts';

// The access token lives only in memory: a reload re-runs authorize, which returns straight away while the login session lasts.
export const SESSION = { token: '' };

export async function api(method: string, path: string, body?: unknown): Promise<Response> {
	const res = await fetch(path, { method, headers: { Authorization: `Bearer ${SESSION.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	if (res.status === 401) {
		await authorize();
		throw new Error('Access token rejected, re-authorizing');
	}
	return res;
}
