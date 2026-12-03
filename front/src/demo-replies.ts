// Canned replies for the demo conversation (demo-stream.ts), in the objects api/src/chat.ts asks Claude for. All places and names are fictional.
export interface Coordinates {
	Latitude: number;
	Longitude: number;
}

export type DemoObject =
	| { type: 'info' | 'question'; msg: string }
	| { type: 'candidates_list' | 'map_pins'; schema: string[]; list: Record<string, string | number>[] }
	| { type: 'heatmap'; image: number[][]; northwest: Coordinates; southeast: Coordinates };

const LOT_A = { Name: 'Lot A, Hardstrasse (demo)', Latitude: 47.3795, Longitude: 8.531 };
const LOT_B = { Name: 'Lot B, Sihlquai (demo)', Latitude: 47.387, Longitude: 8.529 };
const LOT_C = { Name: 'Lot C, Badenerstrasse (demo)', Latitude: 47.385, Longitude: 8.522 };

// Reply n answers the nth message sent in the demo, whatever the message says.
export const DEMO_REPLIES: DemoObject[][] = [
	[
		{ type: 'info', msg: 'Understood: about 800 m² of ground-floor space in Kreis 5 with three-phase power of 100 kVA or more, a loading dock, light-industrial or mixed zoning, under CHF 4,500 a month, from Q1.' },
		{ type: 'question', msg: 'Is this for fulfilment (truck access, last-mile reach) or for a showroom (foot traffic)?' },
	],
	[
		{ type: 'info', msg: 'Looking up loading-dock listings in Kreis 5 and ranking them on loading access and last-mile reach.' },
		{
			type: 'candidates_list',
			schema: ['Name', 'Address', 'Power', 'Latitude', 'Longitude', 'Source'],
			list: [
				{ ...LOT_A, Address: 'Kreis 5, Hardstrasse', Power: '125 kVA', Source: 'n/a' },
				{ ...LOT_B, Address: 'Kreis 5, Sihlquai', Power: '100 kVA', Source: 'n/a' },
				{ ...LOT_C, Address: 'Kreis 5, Badenerstrasse', Power: '80 kVA', Source: 'n/a' },
			],
		},
		{ type: 'info', msg: 'more: Lot C is below the power target. Zoning and lease terms are not checked yet.' },
	],
	[
		{ type: 'info', msg: 'Checking zoning, grid capacity and foot traffic for the three lots.' },
		{
			type: 'candidates_list',
			schema: ['Name', 'Zoning', 'Power', 'Foot traffic', 'Latitude', 'Longitude', 'Source'],
			list: [
				{ ...LOT_A, Zoning: 'Mixed use (demo)', Power: '125 kVA', 'Foot traffic': 'Medium', Source: 'n/a' },
				{ ...LOT_B, Zoning: 'Light industrial (demo)', Power: '100 kVA', 'Foot traffic': 'Low', Source: 'n/a' },
				{ ...LOT_C, Zoning: 'Mixed use (demo)', Power: '80 kVA', 'Foot traffic': 'High', Source: 'n/a' },
			],
		},
		{
			type: 'map_pins',
			schema: ['Name', 'Latitude', 'Longitude'],
			list: [LOT_A, LOT_B, LOT_C],
		},
		{
			type: 'heatmap',
			image: [
				[0.2, 0.5, 0.9],
				[0.3, 0.6, 0.7],
				[0.1, 0.4, 0.5],
			],
			northwest: { Latitude: 47.395, Longitude: 8.505 },
			southeast: { Latitude: 47.38, Longitude: 8.535 },
		},
		{ type: 'info', msg: 'more: foot traffic is an estimate from demo data, not live counts.' },
	],
	[
		{ type: 'info', msg: 'Lot A (demo) fits the brief on power and zoning. Verify the dock height, the crane clearance and the lease break clause before a visit.' },
		{ type: 'question', msg: 'Should I draft a site-visit checklist for Lot A next?' },
	],
];

// Every send after the four canned replies gets this.
export const DEMO_END: DemoObject = { type: 'info', msg: 'This demo conversation has ended. Reload the page to start it again.' };
