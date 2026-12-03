import { api } from './api.ts';
import { authorize } from './auth.ts';

// The saved name, or undefined when api rejects it so the shown name stays as it was.
export async function rename(name: string): Promise<string | undefined> {
	const res = await api('PATCH', '/api/account', { name });
	return res.ok ? (await res.json()).name : undefined;
}

export async function deleteAccount(): Promise<void> {
	if (!confirm('Delete your account and all of its data? This cannot be undone.')) return;
	const res = await api('DELETE', '/api/account');
	if (res.status === 403) await authorize('login');
	if (res.status === 204) location.assign('/');
}

export async function signOut(): Promise<void> {
	if ((await api('POST', '/api/auth/sign-out', {})).status === 204) location.assign('/');
}
