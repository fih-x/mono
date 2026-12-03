import type { Attachment, Message, SearchData } from './search.ts';

// The example content of the Figma design (iteration 2), shown until the search API supplies real data.
export const EXAMPLE: SearchData = {
	parsed: [
		{ key: 'plot size', value: '3–5 ha' },
		{ key: 'rail access', value: '≤ 1 km' },
		{ key: 'grid', value: '≥ 10 MW' },
		{ key: 'flood risk', value: 'low' },
		{ key: 'land price', value: '≤ CHF 600/m²' },
		{ key: 'sources', value: '2 PDFs, 1 message' },
	],
	candidates: [
		{ id: 'a', index: 'A', name: 'Winterthur Grüze', score: '0.82' },
		{ id: 'b', index: 'B', name: 'Root D4, Lucerne', score: '0.74' },
		{ id: 'c', index: 'C', name: 'Thun Nord', score: '0.69' },
	],
	fuzzy: {
		intro: 'I searched public sources with keenable. Three areas match most of your requirements.',
		results: [
			{ candidate: 'a', description: 'Former industrial zone, 4.1 ha, rail siding on site.', meta: 'keenable · 3 sources' },
			{ candidate: 'b', description: 'Business park, 3.6 ha, 400 m to Rotkreuz station.', meta: 'keenable · 4 sources' },
			{ candidate: 'c', description: 'Army land being released, 5.2 ha, near A6.', meta: 'keenable · 5 sources' },
		],
		sourcesIntro: 'More data sits behind these APIs. Pick what to include in the deep search.',
		sources: [
			{ id: 'zoning', name: 'Zoning plans', description: 'Cantonal zoning and building limits', price: 0 },
			{ id: 'flood', name: 'Flood hazard', description: 'Hazard maps, 100- and 300-year events', price: 0 },
			{ id: 'grid', name: 'Grid capacity', description: 'Substation load and connection queue', price: 40 },
			{ id: 'land', name: 'Land registry', description: 'Parcel owners, prices, easements', price: 120 },
		],
	},
	deep: {
		intro: 'I pulled hard data for each candidate. All three meet size and flood limits. Only A has enough grid capacity today.',
		findings: [
			{ candidate: 'a', status: 'meets all', meetsAll: true, facts: [{ key: 'plot', value: '4.1 ha' }, { key: 'rail', value: 'on site' }, { key: 'grid free', value: '12 MW' }, { key: 'flood', value: 'low' }, { key: 'land', value: 'CHF 410/m²' }] },
			{ candidate: 'b', status: 'grid short', meetsAll: false, facts: [{ key: 'plot', value: '3.6 ha' }, { key: 'rail', value: '0.4 km' }, { key: 'grid free', value: '6 MW' }, { key: 'flood', value: 'low' }, { key: 'land', value: 'CHF 580/m²' }] },
			{ candidate: 'c', status: 'grid, flood', meetsAll: false, facts: [{ key: 'plot', value: '5.2 ha' }, { key: 'rail', value: '1.3 km' }, { key: 'grid free', value: '4 MW' }, { key: 'flood', value: 'medium' }, { key: 'land', value: 'CHF 350/m²' }] },
		],
		outro: 'Ask me to compare candidates, or open one to see its report.',
	},
	reports: [
		{
			candidate: 'a',
			meta: 'candidate A · score 0.82 · 3 Dec 2026',
			summary: 'A 4.1 ha former industrial site with its own rail siding. It meets all six requirements. Grid capacity is the main dependency and has a clear path.',
			facts: [{ key: 'plot', value: '4.1 ha' }, { key: 'zoning', value: 'industry, IG3' }, { key: 'rail', value: 'siding on site' }, { key: 'grid free', value: '12 MW · 0.8 km' }, { key: 'flood risk', value: 'low' }, { key: 'land', value: 'CHF 410/m²' }],
			risks: ['Grid connection takes 9–12 months.', 'Soil survey still open on the east parcel.'],
		},
	],
};

// What the user typed and attached in the design, and the chat per stage, so each step shows as in the Figma frames.
export const EXAMPLE_INPUT: { region: string; chats: Message[][]; files: Attachment[][] } = {
	region: 'Northern Switzerland, within 40 km of Zurich',
	chats: [
		[{ role: 'user', text: 'Research campus for ~600 people. 3–5 ha, rail within 1 km, 10 MW grid connection, low flood risk, land under CHF 600/m².' }],
		[],
		[],
		[
			{ role: 'assistant', text: 'Winterthur Grüze is the strongest fit: 4.1 ha in an industrial zone, own rail siding, 12 MW free at the substation 0.8 km away.' },
			{ role: 'user', text: 'How long would the grid connection take?' },
			{ role: 'assistant', text: 'The operator quotes 9–12 months for a 10 MW connection. That fits a 2028 opening.' },
			{ role: 'assistant', text: 'The report draft is ready on the left. Ask me to change any section.' },
			{ role: 'user', text: 'Make the risks section more conservative.' },
			{ role: 'assistant', text: 'Done. The grid timeline now uses the upper estimate, and the soil survey is flagged as a blocker until it is complete.' },
		],
	],
	files: [[{ name: 'site-brief.pdf', size: 2_400_000 }, { name: 'zoning-notes.pdf', size: 860_000 }], [], [], []],
};
