import { createRoot } from 'react-dom/client';

createRoot(document.querySelector('#root')!).render(
	<>
		<h1>Sign up</h1>
		<a href="/api/auth/oauth/google/start" className="button">Continue with Google</a>
		<a href="/api/auth/oauth/github/start" className="button">Continue with GitHub</a>
		<p>Already have an account? <a href="/app/sign-in">Sign in</a></p>
	</>,
);
