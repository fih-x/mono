import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createDb } from './db.ts';

const HOST = process.env.API_HOST;
if (!HOST) throw new Error('API_HOST is required');
const CONFIG = loadConfig(process.env);

await buildApp(CONFIG, createDb(CONFIG.databaseUrl, CONFIG.databaseToken), process.stdout).listen({ host: HOST, port: CONFIG.port });
