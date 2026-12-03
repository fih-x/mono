import { readFileSync } from 'node:fs';
import { required } from '../config.ts';

export type CreditsConfig = {
	webhookSecret: string;
	products: ReadonlyMap<string, number>;
	apiBase: string;
	apiKey: string;
};

export function loadCreditsConfig(env: NodeJS.ProcessEnv): CreditsConfig {
	return {
		webhookSecret: readFileSync(env.CREEM_WEBHOOK_SECRET_FILE!, 'utf8').trim(),
		products: new Map(Object.entries(JSON.parse(env.CREEM_PRODUCTS!) as Record<string, number>)),
		apiBase: required(env, 'CREEM_API_BASE'),
		apiKey: readFileSync(env.CREEM_API_KEY_FILE!, 'utf8').trim(),
	};
}
