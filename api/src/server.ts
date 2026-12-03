import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { loadCreditsConfig } from './credits/config.ts';
import { createDb } from './db.ts';

const HOST = '127.0.0.1';
const CONFIG = { ...loadConfig(process.env), ...loadCreditsConfig(process.env) };

await buildApp(CONFIG, createDb(CONFIG.databaseUrl, CONFIG.databaseToken), process.stdout).listen({ host: HOST, port: CONFIG.port });
