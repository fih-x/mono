import { createRoot } from 'react-dom/client';
import { signInError } from './sign-in-errors.ts';

createRoot(document.querySelector('#root')!).render(
	<>
		<h1>Sign in</h1>
		<p>{signInError(new URLSearchParams(location.search).get('error'))}</p>
		<a href="/api/auth/oauth/google/start" className="button">Continue with Google</a>
		<a href="/api/auth/oauth/github/start" className="button">Continue with GitHub</a>
		<p>No account? <a href="/app/sign-up">Sign up</a></p>
	</>,
);
