// The only place that converts between api's WebAuthn JSON and the browser's credential objects; it uses the browser's own JSON support.
export function requestOptions(json: PublicKeyCredentialRequestOptionsJSON): PublicKeyCredentialRequestOptions {
	return PublicKeyCredential.parseRequestOptionsFromJSON(json);
}

export function creationOptions(json: PublicKeyCredentialCreationOptionsJSON): PublicKeyCredentialCreationOptions {
	return PublicKeyCredential.parseCreationOptionsFromJSON(json);
}

export function credentialJson(credential: PublicKeyCredential): RegistrationResponseJSON | AuthenticationResponseJSON {
	return credential.toJSON();
}
