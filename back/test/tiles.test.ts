import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripTile } from '../src/tiles.ts';

const varint = (value: number): number[] => (value < 0x80 ? [value] : [(value & 0x7f) | 0x80, ...varint(value >>> 7)]);
const field = (tag: number, bytes: number[]) => [tag, ...varint(bytes.length), ...bytes];
// A layer as OpenMapTiles writes it: version (field 15) and a key (field 3) before the name, then features of `size` bytes.
const layer = (name: string, size: number, key = 'class') => field(0x1a, [0x78, 2, ...field(0x1a, [...Buffer.from(key)]), ...field(0x0a, [...Buffer.from(name)]), ...field(0x12, Array(size).fill(7))]);

test('a tile keeps exactly the water, boundary, transportation and building layers, byte for byte and in order', () => {
	const names = ['place', 'water', 'water_name', 'boundary', 'poi', 'transportation', 'transportation_name', 'building', 'park'];
	const layers = Object.fromEntries(names.map((name, index) => [name, layer(name, 50 + index * 40)]));
	const stripped = stripTile(Uint8Array.from([...names.flatMap((name) => layers[name]!), ...layer('place', 9, 'water')]));
	assert.deepEqual(stripped && [...stripped], ['water', 'boundary', 'transportation', 'building'].flatMap((name) => layers[name]!));
});

test('an empty tile stays empty; a truncated or non-layer tile is refused', () => {
	assert.equal(stripTile(new Uint8Array())?.length, 0);
	const tile = layer('water', 300);
	assert.equal(stripTile(Uint8Array.from(tile.slice(0, -1))), null);
	assert.equal(stripTile(Uint8Array.from([0x08, 0, ...tile])), null);
	assert.equal(stripTile(Uint8Array.from([0x1a, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01])), null);
});
