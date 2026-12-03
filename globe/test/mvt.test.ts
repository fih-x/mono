import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeTile } from '../src/mvt.ts';

// A tiny protobuf encoder for a hand-built fixture tile.
const varint = (n: number): number[] => (n < 0x80 ? [n] : [(n & 0x7f) | 0x80, ...varint(Math.floor(n / 128))]);
const bytes = (field: number, payload: number[]) => [...varint((field << 3) | 2), ...varint(payload.length), ...payload];
const number = (field: number, n: number) => [...varint(field << 3), ...varint(n)];
const text = (field: number, s: string) => bytes(field, [...new TextEncoder().encode(s)]);
const zz = (n: number) => (n << 1) ^ (n >> 31);
const geometry = (...commands: number[]) => bytes(4, commands.flatMap(varint));

test('lines, closed rings, zigzag deltas and the style properties decode', () => {
	const ring = [...bytes(2, [0, 0, 1, 1]), ...number(3, 3), ...geometry(9, zz(2), zz(2), 18, zz(2), 0, 0, zz(2), 15)];
	const road = [...bytes(2, [0, 2]), ...number(3, 2), ...geometry(9, zz(10), zz(10), 10, zz(-3), zz(5))];
	const layer = [...text(1, 'water'), ...bytes(2, ring), ...bytes(2, road), ...text(3, 'class'), ...text(3, 'admin_level'), ...bytes(4, text(1, 'ocean')), ...bytes(4, number(4, 2)), ...bytes(4, text(1, 'river')), ...number(5, 4096), ...number(15, 2)];
	const water = decodeTile(new Uint8Array(bytes(3, layer))).get('water')!;
	assert.equal(water.extent, 4096);
	assert.deepEqual(JSON.parse(JSON.stringify(water.features)), [
		{ type: 3, properties: { class: 'ocean', admin_level: 2 }, lines: [[2, 2, 4, 2, 4, 4, 2, 2]] },
		{ type: 2, properties: { class: 'river' }, lines: [[10, 10, 7, 15]] },
	]);
});

test('truncated or malformed tiles throw instead of hanging or reading past the end', () => {
	for (const tile of [[0x80], [...varint(3 << 3 | 2), 10, 1], bytes(3, bytes(4, [])), bytes(3, bytes(2, geometry(9, 4))), bytes(3, [...text(3, 'k'), ...bytes(4, text(1, 'v')), ...bytes(2, bytes(2, [1, 0]))]), bytes(3, [...text(3, 'k'), ...bytes(2, bytes(2, [0, 5]))]), bytes(3, [...text(3, 'k'), ...bytes(4, text(1, 'v')), ...bytes(2, bytes(2, [0]))])]) assert.throws(() => decodeTile(new Uint8Array(tile)), /malformed vector tile/, JSON.stringify(tile));
});

test('a "__proto__" key stays an ordinary property', () => {
	const feature = [...bytes(2, [0, 0]), ...number(3, 2)];
	const layer = [...text(1, 'x'), ...bytes(2, feature), ...text(3, '__proto__'), ...bytes(4, text(1, 'v'))];
	const [decoded] = decodeTile(new Uint8Array(bytes(3, layer))).get('x')!.features;
	assert.deepEqual([decoded!.properties['__proto__'], Object.getPrototypeOf(decoded!.properties)], ['v', null]);
});
