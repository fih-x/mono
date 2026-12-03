import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SRC = resolve(import.meta.dirname, '../src');

test('html has no inline script, style or event handlers', () => {
	for (const name of readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.html'))) {
		assert.doesNotMatch(readFileSync(resolve(SRC, name), 'utf8'), /<script(?![^>]*\ssrc=)|<style|\sstyle=|\son\w+=/i, name);
	}
});

test('scripts never write HTML strings into the DOM', () => {
	for (const name of readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name))) {
		assert.doesNotMatch(readFileSync(resolve(SRC, name), 'utf8'), /innerHTML|dangerouslySetInnerHTML|outerHTML|insertAdjacentHTML|document\.write|\sstyle=\{/, name);
	}
});
