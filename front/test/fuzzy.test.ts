import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Fuzzy, type FuzzyState } from '../src/components/Fuzzy.tsx';

const FOUND: FuzzyState = {
	query: 'Zurich. ice cream shop, foot traffic',
	results: [
		{ title: 'Gelati am See', url: 'https://hellozurich.ch/gelati', snippet: 'By the lake', publishedAt: null },
		{ title: 'Unsafe', url: 'javascript:alert(1)', snippet: null, publishedAt: null },
	],
	sources: [{ title: 'Stadtklima Zürich', url: 'https://data.stadt-zuerich.ch/dataset/temperaturen' }, { title: 'Daten-API', url: 'https://myurbanclimate.ch/api' }],
};
const render = (found: FuzzyState, picked: string[] = [], total?: number) => renderToStaticMarkup(createElement(Fuzzy, { found, picked, total, onPick() {} }));

test('the fuzzy stage lists the web results, linking only https ones, and says when it is searching or failed', () => {
	const html = render(FOUND);
	for (const part of ['2 web results for “Zurich. ice cream shop, foot traffic”.', '<a class="title" href="https://hellozurich.ch/gelati" target="_blank" rel="noreferrer">Gelati am See</a>', 'By the lake', 'hellozurich.ch']) assert.ok(html.includes(part), part);
	assert.ok(!html.includes('href="javascript'));
	const long = render({ ...FOUND, results: [{ ...FOUND.results[0]!, snippet: 'x'.repeat(1000) }] });
	assert.ok(long.includes(`${'x'.repeat(280)}…`) && !long.includes('x'.repeat(281)));
	assert.match(render('searching'), /Searching the web/);
	assert.match(render('failed'), /failed/);
});

test('the ranked data sources are pickable, and the picked set shows one quoted price', () => {
	assert.ok(render(FOUND).includes('0 of 2 sources, one report</span><span class="mono">free until picked'));
	const html = render(FOUND, ['https://myurbanclimate.ch/api'], 52);
	for (const part of ['Stadtklima Zürich', 'data.stadt-zuerich.ch', '1 of 2 sources, one report', '52 credits']) assert.ok(html.includes(part), part);
	assert.deepEqual(html.match(/aria-checked="(true|false)"/g), ['aria-checked="false"', 'aria-checked="true"']);
	assert.match(render(FOUND, ['https://myurbanclimate.ch/api']), /pricing…/);
	assert.match(render({ ...FOUND, sources: [] }), /Claude found no data source/);
});
