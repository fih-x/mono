import { api, getJson } from './api.ts';

export type Candidate = { url: string; title: string };
export type SearchResult = { title: string; url: string; snippet: string | null; publishedAt: string | null };
export type ReportSummary = { id: string; query: string; price: number; status: 'pending' | 'done' | 'failed'; createdAt: string };
export type Report = ReportSummary & { sources: string[]; body: string | null };
// One confirmed purchase: retrying it reuses the key, so api charges at most once.
export type Order = { query: string; urls: string[]; price: number; key: string };

// Undefined when api refused, e.g. 429 after too many searches.
export async function search(query: string): Promise<{ results: SearchResult[]; candidates: Candidate[] } | undefined> {
	const res = await api('POST', '/api/search', { query });
	return res.ok ? res.json() : undefined;
}

export async function quote(query: string, urls: string[]): Promise<number | undefined> {
	const res = await api('POST', '/api/reports/quote', { query, urls });
	return res.ok ? (await res.json()).price : undefined;
}

// Only https URLs from search results become links; anything else (javascript:, http:, data:) stays text.
export function linkable(url: string): boolean {
	return url.startsWith('https://');
}

export function newOrder(query: string, urls: string[], price: number): Order {
	return { query, urls, price, key: crypto.randomUUID() };
}

// The report, the new price after a 409 (to confirm as a new order), or undefined on failure.
// Too few credits leaves for the credits section.
export async function buy(order: Order): Promise<Report | { priceChanged: number } | undefined> {
	const res = await api('POST', '/api/reports', { query: order.query, urls: order.urls, price: order.price }, { 'Idempotency-Key': order.key });
	if (res.status === 409) return { priceChanged: (await res.json()).price };
	if (res.status === 422) location.assign('/app/#credits');
	return res.ok ? res.json() : undefined;
}

export function listReports(): Promise<ReportSummary[]> {
	return getJson('/api/reports');
}

export function getReport(id: string): Promise<Report> {
	return getJson(`/api/reports/${encodeURIComponent(id)}`);
}
