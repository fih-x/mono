import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';

const HOST = '127.0.0.1';
const CONFIG = loadConfig(process.env);

await buildApp(process.stdout).listen({ host: HOST, port: CONFIG.port });
