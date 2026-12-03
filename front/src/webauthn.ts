import { base64url } from './auth.ts';

// The only place that converts between api's WebAuthn JSON (base64url strings) and the browser's credential objects
// (ArrayBuffers); written by hand so passkeys work on browsers without the native JSON helpers (iOS 16+).
export function bytes(text: string): ArrayBuffer {
	return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0)).buffer;
}

function text(buffer: ArrayBuffer): string {
	return base64url(new Uint8Array(buffer));
}

// Sign-in is usernameless, so api sends no allowCredentials to convert.
export function requestOptions(json: { challenge: string }): PublicKeyCredentialRequestOptions {
	return { ...json, challenge: bytes(json.challenge) };
}

type CreationJson = Omit<PublicKeyCredentialCreationOptions, 'challenge' | 'user' | 'excludeCredentials'> & PublicKeyCredentialCreationOptionsJSON;

export function creationOptions(json: CreationJson): PublicKeyCredentialCreationOptions {
	return {
		...json,
		challenge: bytes(json.challenge),
		user: { ...json.user, id: bytes(json.user.id) },
		excludeCredentials: json.excludeCredentials!.map((credential) => ({ ...credential, id: bytes(credential.id) }) as PublicKeyCredentialDescriptor),
	};
}

// The JSON shape api's SimpleWebAuthn expects, for registration and for sign-in.
export function credentialJson(credential: PublicKeyCredential): object {
	const shared = { id: credential.id, rawId: text(credential.rawId), type: credential.type, clientExtensionResults: credential.getClientExtensionResults() };
	if ('attestationObject' in credential.response) {
		const created = credential.response as AuthenticatorAttestationResponse;
		return { ...shared, response: { clientDataJSON: text(created.clientDataJSON), attestationObject: text(created.attestationObject) } };
	}
	const asserted = credential.response as AuthenticatorAssertionResponse;
	return { ...shared, response: { clientDataJSON: text(asserted.clientDataJSON), authenticatorData: text(asserted.authenticatorData), signature: text(asserted.signature) } };
}
