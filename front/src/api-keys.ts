import { api, getJson } from './api.ts';

export type ApiKey = { id: string; prefix: string; createdAt: string };

export async function loadApiKeys(): Promise<ApiKey[]> {
	return getJson<ApiKey[]>('/api/account/api-keys');
}

// The new key with its secret, which api shows only in this response; undefined when api refused.
export async function createApiKey(): Promise<(ApiKey & { key: string }) | undefined> {
	const res = await api('POST', '/api/account/api-keys');
	return res.ok ? res.json() : undefined;
}

export async function revokeApiKey(id: string): Promise<boolean> {
	return (await api('DELETE', `/api/account/api-keys/${encodeURIComponent(id)}`)).status === 204;
}
