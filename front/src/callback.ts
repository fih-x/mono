import { SESSION } from './api.ts';
import { exchange } from './auth.ts';

// Every page that needs the access token runs on /app/callback: exchange restores the address sign-in started from, which picks the page.
SESSION.token = await exchange();
await import('./account.tsx');
