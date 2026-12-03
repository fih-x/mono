import { readFileSync } from 'node:fs';
import type { ProviderName } from './providers.ts';

export type Config = {
	port: number;
	publicOrigin: string;
	databaseUrl: string;
	databaseToken: string;
	providers: Record<ProviderName, { clientId: string; clientSecret: string }>;
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
	return {
		port: Number(required(env, 'API_PORT')),
		publicOrigin: required(env, 'PUBLIC_ORIGIN'),
		databaseUrl: required(env, 'DATABASE_URL'),
		databaseToken: readFileSync(required(env, 'DATABASE_TOKEN_FILE'), 'utf8').trim(),
		providers: {
			google: { clientId: secret(env, 'GOOGLE_CLIENT_ID_FILE'), clientSecret: secret(env, 'GOOGLE_CLIENT_SECRET_FILE') },
			github: { clientId: secret(env, 'GITHUB_CLIENT_ID_FILE'), clientSecret: secret(env, 'GITHUB_CLIENT_SECRET_FILE') },
		},
	};
}

export function required(env: NodeJS.ProcessEnv, name: string): string {
	const value = env[name];
	if (!value) throw new Error(`${name} is required`);
	return value;
}

function secret(env: NodeJS.ProcessEnv, name: string): string {
	return readFileSync(required(env, name), 'utf8').trim();
}
