import { authorize } from './auth.ts';
import { registerPasskey } from './passkeys.ts';

document.querySelector('#register')!.addEventListener('click', async () => {
	const status = await registerPasskey();
	if (status === 204) location.assign('/app/');
	else if (status === 403) await authorize('login');
	else document.querySelector('#message')!.textContent = 'The passkey could not be saved.';
});
