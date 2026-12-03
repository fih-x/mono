// A Map, not an object literal: `?error=constructor` must not match an inherited key.
const ERRORS = new Map([
	['account_exists', 'An account already exists for that sign-up. Sign in with your passkey.'],
	['provider_error', 'Sign-up with that provider did not complete. Please try again.'],
	['no_account', 'There is no account for that identity, and none was created. Sign up first.'],
]);

export function signInError(code: string | null): string | undefined {
	return ERRORS.get(String(code));
}
