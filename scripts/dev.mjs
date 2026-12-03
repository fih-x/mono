// `pnpm run dev`: starts the compose MySQL, provisions and migrates it, runs database, api and back under `node --watch`, and
// rebuilds front and landing on change, with prefixed logs. Settings come from .env (see .env.example); every secret is a file in KEYS_DIR.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, watch, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';

if (!existsSync('.env')) {
	console.error('Missing .env: cp .env.example .env, then fill it in');
	process.exit(1);
}
process.loadEnvFile('.env');
// api talks to api.anthropic.com: a base URL inherited from the shell (a Claude Code session exports its own proxy) would send
// the chat's requests, with the dev key, somewhere else.
delete process.env.ANTHROPIC_BASE_URL;
const required = (name) => process.env[name] || (console.error(`${name} is required in .env`), process.exit(1));
const KEYS = resolve(required('KEYS_DIR'));
const KEY_FILES = ['mysql-root-password', 'mysql-migrate-password', 'mysql-app-password', 'database-token', 'google-client-id', 'google-client-secret', 'creem-test-api-key', 'creem-test-webhook-secret', 'anthropic-api-key', 'keenable-api-key'];
const MISSING = KEY_FILES.filter((name) => !existsSync(`${KEYS}/${name}.txt`));
if (MISSING.length > 0) {
	console.error(`Missing in ${KEYS}: ${MISSING.map((name) => `${name}.txt`).join(', ')}`);
	process.exit(1);
}

const PORT = required('PORT');
// back on PORT, api on PORT + 1, database on PORT + 2: another checkout picks another PORT. A taken port stops here, so a
// second `pnpm run dev` can never end up talking to the first one's services.
const [API_PORT, DATABASE_PORT] = [Number(PORT) + 1, Number(PORT) + 2];
const free = (port) => new Promise((done) => {
	const server = createServer().once('error', () => done(false));
	server.listen(port, () => server.close(() => done(true)));
});
for (const port of [Number(PORT), API_PORT, DATABASE_PORT]) {
	if (!(await free(port))) {
		console.error(`Port ${port} is taken (another pnpm run dev?): pick another PORT in .env`);
		process.exit(1);
	}
}
const COLORS = [36, 35, 33, 32, 34];
const key = (name) => `${KEYS}/${name}.txt`;
const MYSQL = { MYSQL_HOST: '127.0.0.1', MYSQL_PORT: required('MYSQL_PORT'), MYSQL_DATABASE: 'mono', MYSQL_PUBLIC_KEY_FILE: resolve('.dev/mysql-public-key.pem') };
const inMysql = (...args) => spawnSync('docker', ['compose', '-f', 'compose.dev.yml', 'exec', '-T', 'mysql', ...args], { encoding: 'utf8' });
const pnpm = (workspace, script, env) => spawnSync('pnpm', ['--filter', workspace, '--silent', 'run', script], { stdio: 'inherit', env: { ...process.env, ...MYSQL, ...env } }).status === 0 || process.exit(1);

// Start MySQL (published on 127.0.0.1:MYSQL_PORT) and wait until healthy, then pin its RSA public key, which database/ needs for
// password auth without TLS. Ctrl-C stops the node services; MySQL keeps running.
spawnSync('docker', ['compose', '-f', 'compose.dev.yml', 'up', '-d', '--wait', 'mysql'], { stdio: 'inherit' }).status === 0 || process.exit(1);
mkdirSync('.dev', { recursive: true });
writeFileSync(MYSQL.MYSQL_PUBLIC_KEY_FILE, inMysql('cat', '/var/lib/mysql/public_key.pem').stdout);
pnpm('database', 'provision', { MYSQL_USER: 'root', MYSQL_PASSWORD_FILE: key('mysql-root-password'), MYSQL_MIGRATE_PASSWORD_FILE: key('mysql-migrate-password'), MYSQL_APP_PASSWORD_FILE: key('mysql-app-password') });
pnpm('database', 'migrate', { MYSQL_USER: 'mono_migrate', MYSQL_PASSWORD_FILE: key('mysql-migrate-password') });
pnpm('front', 'build');
pnpm('landing', 'build');

const log = (name, index) => (chunk) => String(chunk).trimEnd().split('\n').forEach((line) => console.log(`\x1b[${COLORS[index]}m[${name}]\x1b[0m ${line}`));
const SERVICES = {
	database: ['database/src/main.ts', { ...MYSQL, MYSQL_USER: 'mono_app', MYSQL_PASSWORD_FILE: key('mysql-app-password'), DATABASE_LISTEN_HOST: '127.0.0.1', DATABASE_LISTEN_PORT: String(DATABASE_PORT), DATABASE_TOKEN_FILE: key('database-token') }],
	api: ['api/src/server.ts', {
		API_HOST: '127.0.0.1', API_PORT: String(API_PORT), TRUST_PROXY: '127.0.0.1', PUBLIC_ORIGIN: `http://localhost:${PORT}`, DATABASE_URL: `http://127.0.0.1:${DATABASE_PORT}`, DATABASE_TOKEN_FILE: key('database-token'),
		GOOGLE_CLIENT_ID_FILE: key('google-client-id'), GOOGLE_CLIENT_SECRET_FILE: key('google-client-secret'),
		CREEM_API_BASE: required('CREEM_API_BASE'), CREEM_API_KEY_FILE: key('creem-test-api-key'), CREEM_WEBHOOK_SECRET_FILE: key('creem-test-webhook-secret'), ANTHROPIC_API_KEY_FILE: key('anthropic-api-key'), KEENABLE_API_KEY_FILE: key('keenable-api-key'), ANTHROPIC_MODEL: required('ANTHROPIC_MODEL'),
	}],
	back: ['back/src/main.ts', { PORT, API_URL: `http://127.0.0.1:${API_PORT}`, TRUST_PROXY: '' }],
};
const CHILDREN = Object.entries(SERVICES).map(([name, [entry, env]], index) => {
	const child = spawn(process.execPath, ['--import', 'tsx', '--watch', entry], { env: { ...process.env, ...env } });
	child.stdout.on('data', log(name, index));
	child.stderr.on('data', log(name, index));
	return child;
});
process.on('SIGINT', () => {
	CHILDREN.forEach((child) => child.kill());
	process.exit(130);
});

// back serves front/dist (which bundles globe/) and landing/dist: rebuild them when their sources change. landing/style.css sits outside src; its
// directory is watched (not the file) so editors that save by renaming over it keep triggering rebuilds.
[['front', 3, 'front/src'], ['front', 3, 'globe/src'], ['landing', 4, 'landing/src'], ['landing', 4, 'landing', 'style.css']].forEach(([workspace, index, path, only]) => {
	let pending;
	watch(path, { recursive: only === undefined }, (_event, file) => {
		if (only !== undefined && file !== only) return;
		clearTimeout(pending);
		pending = setTimeout(() => log(workspace, index)(spawnSync('pnpm', ['--filter', workspace, '--silent', 'run', 'build'], { encoding: 'utf8' }).status === 0 ? 'rebuilt' : 'build failed'), 200);
	});
});
