import { api } from './api.ts';
import { authorize } from './auth.ts';

// A rejected name leaves the shown name as it was.
export async function rename(name: string, shown: Element): Promise<void> {
	const res = await api('PATCH', '/api/account', { name });
	if (res.ok) shown.textContent = (await res.json()).name;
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
