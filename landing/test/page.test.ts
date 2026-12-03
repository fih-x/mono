import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { globeFrames } from '../src/globe.ts';

const HTML = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');

test('the built page keeps the product name token and the CTAs, and runs no script', () => {
	assert.ok(HTML.includes('<title>{{PRODUCT_NAME}}</title>'));
	for (const href of ['/app/sign-in', '/app/sign-up']) assert.ok(HTML.includes(`href="${href}"`), href);
	assert.doesNotMatch(HTML, /<script|\sstyle=|\son\w+=/i);
});

test('the prompt opens the region page as a new query, so its chat starts fresh', () => {
	assert.match(HTML, /<form action="\/app\/region" method="get">[\s\S]*<input type="hidden" name="new" value="1"\/>/);
});

test('the globe has 120 frames of 21 rows by 35 columns', () => {
	const frames = globeFrames();
	assert.equal(frames.length, 120);
	for (const frame of frames) assert.deepEqual(frame.split('\n').map((line) => line.length), Array(21).fill(35));
	assert.ok(HTML.includes('<div class="globe" aria-hidden="true"><pre>'));
});

test('the globe steps once per frame within a one-frame clip, and reduced motion stops every animation', () => {
	const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
	assert.match(css, new RegExp(`\\.globe \\{[^}]*height: ${globeFrames()[0]!.split('\n').length}em;`));
	assert.match(css, new RegExp(`steps\\(${globeFrames().length}\\) infinite`));
	assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{\s*animation: none !important;\s*transition: none !important;/);
});
