import { createRoot } from 'react-dom/client';
import { ProviderButtons } from './components/ProviderButtons.tsx';

createRoot(document.querySelector('#root')!).render(
	<>
		<h1>Sign up</h1>
		<ProviderButtons />
		<p>Already have an account? <a href="/app/sign-in">Sign in</a></p>
	</>,
);
