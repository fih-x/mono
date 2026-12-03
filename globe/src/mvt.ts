// Decodes just what the line-art pass draws from a Mapbox Vector Tile: per layer its extent and, per feature, the
// geometry as lines plus the string/integer properties the style table keys on (class, admin_level).
// Tiles come from the network: malformed or truncated input throws instead of looping or reading past the end.
export type Feature = { type: number; properties: Record<string, string | number>; lines: number[][] };
export type Layer = { extent: number; features: Feature[] };

const TEXT = new TextDecoder();

function malformed(): never {
	throw new Error('malformed vector tile');
}

function varint(reader: { bytes: Uint8Array; pos: number }): number {
	let value = 0;
	for (let shift = 0; ; shift += 7) {
		if (reader.pos >= reader.bytes.length) malformed();
		const byte = reader.bytes[reader.pos++]!;
		value += (byte & 0x7f) * 2 ** shift;
		if (byte < 0x80) return value;
	}
}

// Each protobuf field as [field number, varint value, payload]: varint fields fill the value, the others the payload.
function* fields(bytes: Uint8Array): Generator<[number, number, Uint8Array]> {
	const reader = { bytes, pos: 0 };
	while (reader.pos < bytes.length) {
		const key = varint(reader);
		const wire = key & 7;
		if (wire === 0) yield [key >>> 3, varint(reader), bytes.subarray(0, 0)];
		else {
			const length = wire === 2 ? varint(reader) : wire === 1 ? 8 : 4;
			if (reader.pos + length > bytes.length) malformed();
			yield [key >>> 3, 0, bytes.subarray(reader.pos, (reader.pos += length))];
		}
	}
}

function packed(bytes: Uint8Array): number[] {
	const reader = { bytes, pos: 0 };
	const values = [];
	while (reader.pos < bytes.length) values.push(varint(reader));
	return values;
}

const zigzag = (value: number) => (value >>> 1) ^ -(value & 1);

// MoveTo starts a line, LineTo extends it, ClosePath repeats its first point; coordinates are zigzag deltas.
function lines(commands: number[]): number[][] {
	const result: number[][] = [];
	let [line, x, y, index] = [[] as number[], 0, 0, 0];
	while (index < commands.length) {
		const command = commands[index++]!;
		if ((command & 7) === 7) line.push(line[0]!, line[1]!);
		else if ((command & 7) !== 7) for (let count = command >>> 3; count > 0; count--) {
			if (index + 2 > commands.length) malformed();
			x += zigzag(commands[index++]!);
			y += zigzag(commands[index++]!);
			if ((command & 7) === 1) result.push((line = []));
			line.push(x, y);
		}
	}
	return result;
}

function value(bytes: Uint8Array): string | number {
	const field = fields(bytes).next();
	if (field.done) return malformed();
	const [number, payload] = [field.value[1], field.value[2]];
	return field.value[0] === 1 ? TEXT.decode(payload) : field.value[0] === 6 ? zigzag(number) : number;
}

export function decodeTile(bytes: Uint8Array): Map<string, Layer> {
	const layers = new Map<string, Layer>();
	for (const [field, , layer] of fields(bytes)) {
		if (field !== 3) continue;
		const parts = { name: '', extent: 4096, keys: [] as string[], values: [] as (string | number)[], features: [] as Uint8Array[] };
		for (const [part, number, payload] of fields(layer)) {
			if (part === 1) parts.name = TEXT.decode(payload);
			else if (part === 2) parts.features.push(payload);
			else if (part === 3) parts.keys.push(TEXT.decode(payload));
			else if (part === 4) parts.values.push(value(payload));
			else if (part === 5) parts.extent = number;
		}
		layers.set(parts.name, { extent: parts.extent, features: parts.features.map((feature) => {
			// Property keys come from the tile: a prototype-free object keeps "__proto__" an ordinary key.
			const decoded: Feature = { type: 0, properties: Object.create(null), lines: [] };
			for (const [part, number, payload] of fields(feature)) {
				if (part === 2) packed(payload).forEach((key, at, tags) => at % 2 === 0 && (decoded.properties[parts.keys[key] ?? malformed()] = parts.values[tags[at + 1]!] ?? malformed()));
				else if (part === 3) decoded.type = number;
				else if (part === 4) decoded.lines = lines(packed(payload));
			}
			return decoded;
		}) });
	}
	return layers;
}
