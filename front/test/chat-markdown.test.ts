import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellLink, splitTables } from '../src/chat-markdown.ts';

test('a reply splits into text and tables, with cells trimmed', () => {
	const reply = 'Three spots:\n\n| Name | Source |\n|---|:---:|\n| Dieci | https://a.test/x |\n| ORO | n/a |\n\nCheck hours first.';
	assert.deepEqual(splitTables(reply), [
		{ kind: 'text', text: 'Three spots:\n' },
		{ kind: 'table', header: ['Name', 'Source'], rows: [['Dieci', 'https://a.test/x'], ['ORO', 'n/a']] },
		{ kind: 'text', text: '\nCheck hours first.' },
	]);
});

test('pipes without a separator line, and a row still streaming in, stay text', () => {
	assert.deepEqual(splitTables('| not | a table |'), [{ kind: 'text', text: '| not | a table |' }]);
	assert.deepEqual(splitTables('| A | B |\n|---|---|\n| 1 | 2'), [{ kind: 'table', header: ['A', 'B'], rows: [] }, { kind: 'text', text: '| 1 | 2' }]);
});

test('only http(s) URLs and Markdown links to them become links', () => {
	assert.deepEqual(cellLink('https://a.test/x'), { text: 'https://a.test/x', href: 'https://a.test/x' });
	assert.deepEqual(cellLink('[zuerich.com](https://zuerich.com/en)'), { text: 'zuerich.com', href: 'https://zuerich.com/en' });
	assert.equal(cellLink('javascript:alert(1)'), undefined);
	assert.equal(cellLink('[x](javascript:alert(1))'), undefined);
	assert.equal(cellLink('n/a'), undefined);
});
