import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

type Cbor = number | string | Uint8Array | Map<number | string, Cbor>;

// The CBOR subset WebAuthn needs: integers, byte and text strings, maps.
function cbor(value: Cbor): Buffer {
	const head = (major: number, n: number) => Buffer.from(n < 24 ? [(major << 5) | n] : n < 256 ? [(major << 5) | 24, n] : [(major << 5) | 25, n >> 8, n & 255]);
	if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
	if (typeof value === 'string') return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
	if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value]);
	return Buffer.concat([head(5, value.size), ...[...value].flatMap(([key, entry]) => [cbor(key), cbor(entry)])]);
}

// A software passkey (P-256, attestation "none") for the RP at `origin`; flags default to user present + verified.
export function softAuthenticator(origin: string) {
	const rpIdHash = createHash('sha256').update(new URL(origin).hostname).digest();
	const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const { x, y } = publicKey.export({ format: 'jwk' });
	const rawId = randomBytes(16);
	const id = rawId.toString('base64url');
	let counter = 0;
	const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false })).toString('base64url');
	return {
		id,
		register(challenge: string, flags = 0x45) {
			const coseKey = cbor(new Map<number, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(String(x), 'base64url')], [-3, Buffer.from(String(y), 'base64url')]]));
			const authData = Buffer.concat([rpIdHash, Buffer.from([flags, 0, 0, 0, 0]), Buffer.alloc(16), Buffer.from([0, rawId.length]), rawId, coseKey]);
			const attestationObject = cbor(new Map<string, Cbor>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
			return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: clientData('webauthn.create', challenge), attestationObject: attestationObject.toString('base64url') } };
		},
		// Asserts with this key for `credentialId` (default: its own), counting up like a real authenticator; flags default to present + verified.
		authenticate(challenge: string, credentialId = id, flags = 0x05) {
			const authenticatorData = Buffer.concat([rpIdHash, Buffer.from([flags, 0, 0, 0, ++counter])]);
			const clientDataJSON = clientData('webauthn.get', challenge);
			const signature = sign('sha256', Buffer.concat([authenticatorData, createHash('sha256').update(Buffer.from(clientDataJSON, 'base64url')).digest()]), privateKey);
			return { id: credentialId, rawId: credentialId, type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON, authenticatorData: authenticatorData.toString('base64url'), signature: signature.toString('base64url') } };
		},
	};
}
