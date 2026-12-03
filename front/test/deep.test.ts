import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Deep, type DeepState } from '../src/components/Deep.tsx';
import type { Report } from '../src/reports.ts';

const REPORT: Report = { id: '9', query: 'Zurich ice cream', price: 50, status: 'done', createdAt: '2026-12-03T15:00:00Z', sources: ['https://data.stadt-zuerich.ch/t', 'javascript:alert(1)'], body: 'Foot traffic peaks at <b>Bellevue</b>.<img src=x onerror=alert(1)>' };
const render = (state: DeepState) => renderToStaticMarkup(createElement(Deep, { state, sources: 2, onRetry() {}, onConfirm() {} }));

test('while the report runs a spinner says what happens; a refused start and a changed price say so, with the new price to confirm', () => {
	assert.ok(render('running').includes('<span class="spinner" aria-hidden="true"></span> Fetching 2 sources and writing the report…'));
	assert.ok(render('unavailable').includes('The deep search did not answer. <button type="button" class="button outline sm">Try again</button>'));
	assert.ok(render({ priceChanged: 65 }).includes('The price changed to 65 credits. <button type="button" class="button outline sm">Run for 65 credits</button>'));
});

test('the finished report renders its body and sources as text, linking only https sources; a failed one shows the refund', () => {
	const html = render(REPORT);
	assert.ok(html.includes('<pre class="report">Foot traffic peaks at &lt;b&gt;Bellevue&lt;/b&gt;.&lt;img src=x onerror=alert(1)&gt;</pre>'), html);
	assert.ok(html.includes('<a href="https://data.stadt-zuerich.ch/t" target="_blank" rel="noreferrer">'));
	assert.ok(!html.includes('href="javascript') && html.includes('<code>javascript:alert(1)</code>'));
	assert.ok(render({ ...REPORT, status: 'failed', body: null }).includes('The report failed; its 50 credits were refunded.'));
});
