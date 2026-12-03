// An upstream answer: its value, or the HTTP status it refused with (timeouts and network errors still throw).
export type Upstream<T> = { ok: true; value: T } | { ok: false; status: number };

// The LLM behind one call: a system rule, one user message, a token cap; it has no tools.
export type Llm = (request: { system: string; prompt: string; maxTokens: number }) => Promise<Upstream<string>>;

// Web text goes into prompts inside <tag> delimiters: without angle brackets it cannot close or open one.
export function untrusted(text: string) {
	return text.replace(/[<>]/g, '');
}

const MESSAGES = 'https://api.anthropic.com/v1/messages';
const TIMEOUT_MS = 60_000;

export function createAnthropic(apiKey: string, model: string): Llm {
	return async ({ system, prompt, maxTokens }) => {
		const response = await fetch(MESSAGES, {
			method: 'POST',
			headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
			// Thinking off: models that think by default spend a small max_tokens on a thinking block and answer no text at all.
			body: JSON.stringify({ model, max_tokens: maxTokens, thinking: { type: 'disabled' }, system, messages: [{ role: 'user', content: prompt }] }),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!response.ok) return { ok: false, status: response.status };
		const { content } = (await response.json()) as { content: { type: string; text?: string }[] };
		return { ok: true, value: content.filter((part) => part.type === 'text').map((part) => part.text).join('') };
	};
}
