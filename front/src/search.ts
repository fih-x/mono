// What the search backend hands the region page. Until its API is wired there, the page shows these empty.

// One line of the chat: the assistant answers in plain text, the user in bubbles.
export interface Message {
	role: 'assistant' | 'user';
	text: string;
}

// An attached brief: an uploaded File, or one already on the server.
export interface Attachment {
	name: string;
	size: number;
}

export interface Fact {
	key: string;
	value: string;
}

export interface Candidate {
	id: string;
	index: string;
	name: string;
	score: string;
}

export interface Result {
	candidate: string;
	description: string;
	meta: string;
}

// Data the extended research can pull in; price in credits, 0 when included.
export interface DataSource {
	id: string;
	name: string;
	description: string;
	price: number;
}

export interface Findings {
	candidate: string;
	facts: Fact[];
	status: string;
	meetsAll: boolean;
}

// A site report, written as Markdown.
export interface Report {
	candidate: string;
	markdown: string;
}

// One source a search read: what it is, where it comes from, what it returned, and where to check it.
export interface Source {
	name: string;
	detail: string;
	result: string;
	url: string;
}

// What a search did, shown after it: the sources it read and what it left out, each with a count or reason.
export interface Searched {
	meta: string;
	sources: Source[];
	rest: Fact[];
}

export interface SearchData {
	parsed: Fact[];
	candidates: Candidate[];
	fuzzy: { intro: string; results: Result[]; searched: Searched; sourcesIntro: string; sources: DataSource[] };
	deep: { intro: string; findings: Findings[]; checked: Searched; outro: string };
	reports: Report[];
}
