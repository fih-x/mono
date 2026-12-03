// A Map, not an object literal: `?error=constructor` must not match an inherited key.
const ERRORS = new Map([
	['account_exists', 'An account with that email already exists. Continue with the provider you used before.'],
	['provider_error', 'Sign-up with that provider did not complete. Please try again.'],
]);

export function signInError(code: string | null): string | undefined {
	return ERRORS.get(String(code));
}
