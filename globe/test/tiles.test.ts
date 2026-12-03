import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lonLatOf, stream, TileCache, tileOf, zoomFor } from '../src/tiles.ts';

test('tile coordinates match Web Mercator and invert', () => {
	assert.deepEqual(tileOf(13.4, 52.5, 5), [17, 10]);
	assert.deepEqual(tileOf(-180, 89, 3), [0, 0]);
	assert.deepEqual(tileOf(180, -89, 3), [7, 7]);
	const [lon, lat] = lonLatOf(5, 17.5, 10.5);
	assert.deepEqual(tileOf(lon, lat, 5), [17, 10]);
	assert.deepEqual(lonLatOf(1, 1, 1), [0, 0]);
});

test('zoom grows as the camera comes down and stays within 0..14', () => {
	assert.deepEqual([zoomFor(100), zoomFor(3), zoomFor(0.01), zoomFor(0.00001)], [0, 2, 10, 14]);
});

test('the cache evicts the least recently used tile, and streaming fetches only new tiles and aborts left ones', () => {
	const evicted: string[] = [];
	const cache = new TileCache<string>(2, (value) => evicted.push(value));
	cache.set('a', 'A');
	cache.set('b', 'B');
	cache.get('a');
	cache.set('c', 'C');
	assert.deepEqual([[...cache.entries.keys()], evicted], [['a', 'c'], ['B']]);
	const pending = new Map<string, AbortController>();
	const loads: string[] = [];
	stream(new Set(['a', 'd', 'e']), cache, pending, (key) => loads.push(key));
	const left = pending.get('e')!;
	stream(new Set(['a', 'd']), cache, pending, (key) => loads.push(key));
	assert.deepEqual([loads, [...pending.keys()], left.signal.aborted], [['d', 'e'], ['d'], true]);
});
