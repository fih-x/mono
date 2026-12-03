import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Reply } from '../src/components/Reply.tsx';

const render = (text: string) => renderToStaticMarkup(createElement(Reply, { text }));

test('replies render Markdown: emphasis, lists, code, tables and links that open in a new tab', () => {
	const html = render('## Spots\n\n**Dieci** is *good*.\n\n- one\n- two\n\n`code`\n\n| Name | Source |\n|---|---|\n| ORO | [zurich10](https://zurich10.com/gelato) |');
	for (const part of ['<h2>Spots</h2>', '<strong>Dieci</strong>', '<em>good</em>', '<li>one</li>', '<code>code</code>', '<div class="table"><table>', '<a href="https://zurich10.com/gelato" target="_blank" rel="noreferrer">zurich10</a>']) {
		assert.ok(html.includes(part), part);
	}
});

test('raw HTML and javascript: links in a reply are not rendered', () => {
	const html = render('<img src=x onerror=alert(1)> [click](javascript:alert(1))');
	assert.ok(!html.includes('<img'));
	assert.ok(!html.includes('javascript:'));
});
