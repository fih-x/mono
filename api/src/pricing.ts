// Report pricing in credits (1 credit = $0.01). LLM_BUDGET_USD is a hard bound: the report pipeline caps the LLM input and
// max_tokens so that one report's LLM calls can never cost more.
export const PRICING = {
	creditsPerUsd: 100,
	keenablePageUsd: 0.004,
	llmBudgetUsd: 0.05,
	markup: 0.3,
	minCredits: 50,
};

// Keenable requests: one fetch per source plus the report's web-sentiment search.
export function reportPrice(urlCount: number) {
	const costUsd = (urlCount + 1) * PRICING.keenablePageUsd + PRICING.llmBudgetUsd;
	return Math.max(PRICING.minCredits, Math.ceil(costUsd * (1 + PRICING.markup) * PRICING.creditsPerUsd));
}
