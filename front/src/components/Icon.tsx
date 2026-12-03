// The design's line icons: Lucide's own paths under their lucide-react names, drawn 16px in the current text colour.
const PATHS = {
	'arrow-left': ['m12 19-7-7 7-7', 'M19 12H5'],
	'arrow-right': ['M5 12h14', 'm12 5 7 7-7 7'],
	'arrow-up': ['m5 12 7-7 7 7', 'M12 19V5'],
	'arrow-up-right': ['M7 7h10v10', 'M7 17 17 7'],
	'check': ['M20 6 9 17l-5-5'],
	'chevron-left': ['m15 18-6-6 6-6'],
	'chevron-right': ['m9 18 6-6-6-6'],
	'coins': ['M2 8a6 6 0 1 0 12 0a6 6 0 1 0-12 0', 'M18.09 10.37A6 6 0 1 1 10.34 18', 'M7 6h1v4', 'm16.71 13.88.7.71-2.82 2.82'],
	'download': ['M12 15V3', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5'],
	'file-text': ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M10 9H8', 'M16 13H8', 'M16 17H8'],
	'map': ['M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z', 'M15 5.764v15', 'M9 3.236v15'],
	'paperclip': ['m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48'],
	'x': ['M18 6 6 18', 'm6 6 12 12'],
};

// 2.25 in Lucide's 24px grid is the design's 1.5px stroke at 16px.
export function Icon({ name }: { name: keyof typeof PATHS }) {
	return (
		<svg className="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			{PATHS[name].map((d) => <path key={d} d={d} />)}
		</svg>
	);
}
