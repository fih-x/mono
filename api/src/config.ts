export type Config = {
	port: number;
	publicOrigin: string;
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
	return {
		port: Number(required(env, 'API_PORT')),
		publicOrigin: required(env, 'PUBLIC_ORIGIN'),
	};
}

function required(env: NodeJS.ProcessEnv, name: string): string {
	const value = env[name];
	if (!value) throw new Error(`${name} is required`);
	return value;
}
