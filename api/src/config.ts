import { readFileSync } from 'node:fs';

export type Config = {
	port: number;
	publicOrigin: string;
	databaseUrl: string;
	databaseToken: string;
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
	return {
		port: Number(required(env, 'API_PORT')),
		publicOrigin: required(env, 'PUBLIC_ORIGIN'),
		databaseUrl: required(env, 'DATABASE_URL'),
		databaseToken: readFileSync(required(env, 'DATABASE_TOKEN_FILE'), 'utf8').trim(),
	};
}

function required(env: NodeJS.ProcessEnv, name: string): string {
	const value = env[name];
	if (!value) throw new Error(`${name} is required`);
	return value;
}
