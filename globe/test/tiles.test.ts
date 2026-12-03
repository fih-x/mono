import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawable, lonLatOf, stream, streamed, TileCache, tileOf, zoomFor } from '../src/tiles.ts';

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

test('the old level of detail stays drawn until the new one covers the view, in both directions', () => {
	const loaded = (...keys: string[]) => (key: string) => keys.includes(key);
	const children = new Set(['3/2/2', '3/3/2', '3/2/3', '3/3/3']);
	assert.deepEqual([...drawable(children, loaded('2/1/1', '3/2/2', '3/3/2'))], ['2/1/1']);
	assert.deepEqual([...drawable(children, loaded('2/1/1', ...children))].sort(), [...children].sort());
	assert.deepEqual([...drawable(new Set(['2/1/1']), loaded('3/2/2', '3/3/3'))].sort(), ['3/2/2', '3/3/3']);
	assert.deepEqual([...drawable(new Set(['2/1/1']), loaded('2/1/1', '3/2/2'))], ['2/1/1']);
	assert.deepEqual([...drawable(children, loaded('3/2/2'))], ['3/2/2']);
	assert.deepEqual([...drawable(children, loaded())], []);
	// The nearest loaded ancestor may be several levels up; it hides the loaded neighbouring group it also covers.
	assert.deepEqual([...drawable(children, loaded('1/0/0'))], ['1/0/0']);
	assert.deepEqual([...drawable(new Set([...children, '3/0/2', '3/1/2', '3/0/3', '3/1/3']), loaded('1/0/0', '3/0/2', '3/1/2', '3/0/3', '3/1/3'))], ['1/0/0']);
});

test('streaming keeps the whole-world tile and the loading ancestors of visible tiles, and drops other loads', () => {
	const pending = new Map(['1/0/0', '2/3/3', '4/4/4'].map((key) => [key, new AbortController()]));
	assert.deepEqual([...streamed(new Set(['3/2/2', '3/3/2']), pending)].sort(), ['0/0/0', '1/0/0', '3/2/2', '3/3/2']);
});
