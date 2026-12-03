import { authorize } from './auth.ts';

// The access token lives only in memory: a reload re-runs authorize, which returns straight away while the login session lasts.
export const SESSION = { token: '' };

export async function api(method: string, path: string, body?: unknown): Promise<Response> {
	const headers: Record<string, string> = { Authorization: `Bearer ${SESSION.token}` };
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	const res = await fetch(path, { method, headers, body: JSON.stringify(body) });
	if (res.status === 401) {
		await authorize();
		throw new Error('Access token rejected, re-authorizing');
	}
	return res;
}
