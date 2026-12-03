import type { Upstream } from './llm.ts';

// Keenable web search: the only way our servers reach the open web (with Anthropic for the LLM). Keenable leaves out
// snippet when it has no excerpt, and published_at when the date is unknown.
export type SearchResult = { title: string; url: string; snippet?: string; published_at?: string };
// A fetched page; with an extraction prompt, content is Keenable's answer for that page (absent when the fetch failed).
export type Page = { url: string; content?: string };
export type Keenable = { search(query: string, maxResults: number): Promise<Upstream<SearchResult[]>>; fetch(urls: string[], prompt: string): Promise<Upstream<Page[]>> };

const BASE = 'https://api.keenable.ai';
const TIMEOUT_MS = 30_000;

export function createKeenable(apiKey: string): Keenable {
	return {
		async search(query, maxResults) {
			const response = await fetch(`${BASE}/v1/search`, {
				method: 'POST',
				headers: { 'x-api-key': apiKey, 'content-type': 'application/json' },
				body: JSON.stringify({ query, max_results: maxResults }),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (!response.ok) return { ok: false, status: response.status };
			return { ok: true, value: ((await response.json()) as { results: SearchResult[] }).results };
		},
		async fetch(urls, prompt) {
			const response = await fetch(`${BASE}/v1/fetch`, {
				method: 'POST',
				headers: { 'x-api-key': apiKey, 'content-type': 'application/json' },
				body: JSON.stringify({ urls, content: { prompt } }),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (!response.ok) return { ok: false, status: response.status };
			return { ok: true, value: ((await response.json()) as { results: Page[] }).results };
		},
	};
}
