export type Block = { kind: 'text'; text: string } | { kind: 'table'; header: string[]; rows: string[][] };

const ROW = /^\s*\|.*\|\s*$/;
const SEPARATOR = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;
const BARE_URL = /^https?:\/\/\S+$/;
const LINK = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/;

function cells(line: string): string[] {
	return line.trim().slice(1, -1).split('|').map((cell) => cell.trim());
}

// Splits a reply into text and Markdown tables; a table row still streaming in (no closing pipe yet) stays text until it is complete.
export function splitTables(markdown: string): Block[] {
	const lines = markdown.split('\n');
	const blocks: Block[] = [];
	let text: string[] = [];
	for (let index = 0; index < lines.length; index++) {
		if (!ROW.test(lines[index]!) || !SEPARATOR.test(lines[index + 1] ?? '')) {
			text.push(lines[index]!);
			continue;
		}
		if (text.length > 0) blocks.push({ kind: 'text', text: text.join('\n') });
		text = [];
		const header = cells(lines[index]!);
		const rows: string[][] = [];
		for (index += 2; index < lines.length && ROW.test(lines[index]!); index++) rows.push(cells(lines[index]!));
		index--;
		blocks.push({ kind: 'table', header, rows });
	}
	if (text.length > 0) blocks.push({ kind: 'text', text: text.join('\n') });
	return blocks;
}

// A cell that is only an http(s) URL or a Markdown link to one becomes a link; anything else, javascript: URLs included, stays text.
export function cellLink(cell: string): { text: string; href: string } | undefined {
	if (BARE_URL.test(cell)) return { text: cell, href: cell };
	const link = LINK.exec(cell);
	return link === null ? undefined : { text: link[1]!, href: link[2]! };
}
