import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Deep, type DeepState } from '../src/components/Deep.tsx';
import { ReportView } from '../src/components/Reports.tsx';
import type { Report } from '../src/reports.ts';

const REPORT: Report = { id: '9', query: 'Zurich ice cream', price: 50, status: 'done', createdAt: '2026-12-03T15:00:00Z', sources: ['https://data.stadt-zuerich.ch/t', 'javascript:alert(1)'], body: '# Report\n\nFoot traffic peaks at **Bellevue**.<img src=x onerror=alert(1)> [x](javascript:alert(1))' };
const render = (state: DeepState) => renderToStaticMarkup(createElement(Deep, { state, sources: 2, onRetry() {}, onConfirm() {} }));

test('while the report runs a spinner says what happens; a refused start and a changed price say so, with the new price to confirm', () => {
	assert.ok(render('running').includes('<span class="spinner" aria-hidden="true"></span> Fetching 2 sources and writing the report…'));
	assert.ok(render('unavailable').includes('The deep search did not answer. <button type="button" class="button outline sm">Try again</button>'));
	assert.ok(render({ priceChanged: 65 }).includes('The price changed to 65 credits. <button type="button" class="button outline sm">Run for 65 credits</button>'));
});

test('the finished report renders its body as safe Markdown and its sources as text, linking only https sources; a failed one shows the refund', () => {
	const html = render(REPORT);
	assert.ok(html.includes('<div class="reply"><h1>Report</h1>') && html.includes('Foot traffic peaks at <strong>Bellevue</strong>.'), html);
	assert.ok(!html.includes('<img') && !html.includes('# Report'), html);
	assert.ok(html.includes('<a href="https://data.stadt-zuerich.ch/t" target="_blank" rel="noreferrer">'));
	assert.ok(!html.includes('href="javascript') && html.includes('<code>javascript:alert(1)</code>'));
	assert.ok(render({ ...REPORT, status: 'failed', body: null }).includes('The report failed; its 50 credits were refunded.'));
});

test('a report opened from the account page (#report/<id>) renders its body as the same safe Markdown', () => {
	const data = Object.assign(Promise.resolve(REPORT), { status: 'fulfilled', value: REPORT });
	const html = renderToStaticMarkup(createElement(ReportView, { data }));
	assert.ok(html.includes('<div class="card reply"><h1>Report</h1>') && html.includes('<strong>Bellevue</strong>'), html);
	assert.ok(!html.includes('<img') && !html.includes('href="javascript'), html);
});
