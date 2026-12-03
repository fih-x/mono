import { authorize } from './auth.ts';

// The access token lives only in memory: a reload re-runs authorize, which returns straight away while the login session lasts.
export const SESSION = { token: '' };

export async function api(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Response> {
	const headers: Record<string, string> = { ...extra, Authorization: `Bearer ${SESSION.token}` };
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	const res = await fetch(path, { method, headers, body: JSON.stringify(body) });
	if (res.status === 401) {
		await authorize(undefined, location.pathname);
		throw new Error('Access token rejected, re-authorizing');
	}
	return res;
}

// GETs a JSON resource; any non-2xx rejects, so an error body is never rendered as data.
export async function getJson<T>(path: string): Promise<T> {
	const res = await api('GET', path);
	if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
	return res.json();
}
