import { createRoot } from 'react-dom/client';
import { ProviderButtons } from './components/ProviderButtons.tsx';
import { signInError } from './sign-in-errors.ts';

createRoot(document.querySelector('#root')!).render(
	<>
		<h1>Sign in</h1>
		<p>{signInError(new URLSearchParams(location.search).get('error'))}</p>
		<ProviderButtons />
		<p>No account? <a href="/app/sign-up">Sign up</a></p>
	</>,
);
