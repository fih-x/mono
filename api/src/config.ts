import { readFileSync } from 'node:fs';
import type { ProviderName } from './providers.ts';

export type Config = {
	port: number;
	publicOrigin: string;
	productName: string;
	databaseUrl: string;
	databaseToken: string;
	providers: Record<ProviderName, { clientId: string; clientSecret: string }>;
	webhookSecret: string;
	products: ReadonlyMap<string, number>;
	apiBase: string;
	apiKey: string;
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
	return {
		port: Number(required(env, 'API_PORT')),
		publicOrigin: required(env, 'PUBLIC_ORIGIN'),
		productName: required(env, 'PRODUCT_NAME'),
		databaseUrl: required(env, 'DATABASE_URL'),
		databaseToken: readFileSync(required(env, 'DATABASE_TOKEN_FILE'), 'utf8').trim(),
		providers: {
			google: { clientId: secret(env, 'GOOGLE_CLIENT_ID_FILE'), clientSecret: secret(env, 'GOOGLE_CLIENT_SECRET_FILE') },
			github: { clientId: secret(env, 'GITHUB_CLIENT_ID_FILE'), clientSecret: secret(env, 'GITHUB_CLIENT_SECRET_FILE') },
		},
		webhookSecret: secret(env, 'CREEM_WEBHOOK_SECRET_FILE'),
		products: new Map(Object.entries(JSON.parse(required(env, 'CREEM_PRODUCTS')) as Record<string, number>)),
		apiBase: required(env, 'CREEM_API_BASE'),
		apiKey: secret(env, 'CREEM_API_KEY_FILE'),
	};
}

function required(env: NodeJS.ProcessEnv, name: string): string {
	const value = env[name];
	if (!value) throw new Error(`${name} is required`);
	return value;
}

function secret(env: NodeJS.ProcessEnv, name: string): string {
	return readFileSync(required(env, name), 'utf8').trim();
}
