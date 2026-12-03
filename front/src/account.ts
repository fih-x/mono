import { api, SESSION } from './api.ts';
import { exchange } from './auth.ts';
import { renderCredits } from './credits.ts';

interface Account {
	email: string;
	name: string | null;
	createdAt: string;
	identities: { provider: string; createdAt: string }[];
}

SESSION.token = await exchange();
const account: Account = await (await api('GET', '/api/account')).json();
document.querySelector('#name')!.textContent = account.name;
document.querySelector('#email')!.textContent = account.email;
document.querySelector('#created')!.textContent = new Date(account.createdAt).toLocaleDateString();
await renderCredits();
for (const identity of account.identities) {
	const item = document.createElement('li');
	item.textContent = `${identity.provider}, linked ${new Date(identity.createdAt).toLocaleDateString()}`;
	document.querySelector('#identities')!.append(item);
}
