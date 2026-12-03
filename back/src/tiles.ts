// The globe draws only these OpenMapTiles layers; every other layer of an upstream tile is dropped without decoding it.
const KEPT_LAYERS = new Set(['water', 'boundary', 'transportation', 'building']);
const LAYER_TAG = (3 << 3) | 2; // Tile.layers: field 3, length-delimited
const NAME_TAG = (1 << 3) | 2; // Layer.name: field 1, length-delimited

// A protobuf varint at `at`: [value, next offset], or [-1, …] when it runs past the end or past 32 bits.
function varint(bytes: Uint8Array, at: number): [number, number] {
	let value = 0;
	for (let shift = 0; shift < 35; shift += 7) {
		const byte = bytes[at++];
		if (byte === undefined) break;
		value += (byte & 0x7f) * 2 ** shift;
		if (byte < 0x80) return [value, at];
	}
	return [-1, at];
}

function layerName(layer: Uint8Array): string | undefined {
	for (let at = 0; at < layer.length; ) {
		const [tag, next] = varint(layer, at);
		const [value, end] = varint(layer, next);
		if (tag === NAME_TAG) return new TextDecoder().decode(layer.subarray(end, end + value));
		if ((tag & 7) === 0) at = end;
		else if ((tag & 7) === 2 && value >= 0) at = end + value;
		else return undefined;
	}
	return undefined;
}

// The tile with only the kept layers, each copied byte for byte; null when the tile is not a well-formed list of layers.
export function stripTile(tile: Uint8Array): Uint8Array | null {
	const kept: Uint8Array[] = [];
	for (let at = 0; at < tile.length; ) {
		const start = at;
		const [tag, next] = varint(tile, at);
		const [length, body] = varint(tile, next);
		at = body + length;
		if ((tag & 7) !== 2 || length < 0 || at > tile.length) return null;
		if (tag === LAYER_TAG && KEPT_LAYERS.has(layerName(tile.subarray(body, at)) ?? '')) kept.push(tile.subarray(start, at));
	}
	return Buffer.concat(kept);
}
