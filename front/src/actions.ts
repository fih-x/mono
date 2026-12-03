import { api } from './api.ts';

// A rejected name leaves the shown name as it was.
export async function rename(name: string, shown: Element): Promise<void> {
	const res = await api('PATCH', '/api/account', { name });
	if (res.ok) shown.textContent = (await res.json()).name;
}
