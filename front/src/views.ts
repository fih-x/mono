import { loadApiKeys, type ApiKey } from './api-keys.ts';
import { followPayment, loadCredits, type CreditsData } from './credits.ts';
import { getReport, listReports, type Report, type ReportSummary } from './reports.ts';

export type View =
	| { name: 'search' }
	| { name: 'reports'; reports: Promise<ReportSummary[]> }
	| { name: 'report'; report: Promise<Report> }
	| { name: 'account'; credits: Promise<CreditsData>; apiKeys: Promise<ApiKey[]> };

function load(hash: string): View {
	if (hash === '#search') return { name: 'search' };
	if (hash === '#reports') return { name: 'reports', reports: listReports() };
	if (hash.startsWith('#report/')) return { name: 'report', report: getReport(hash.slice('#report/'.length)) };
	// Creem may append its own query to the success URL, so only the start of the hash is matched.
	if (hash.startsWith('#credits?paid')) void followPayment(10, 3000);
	return { name: 'account', credits: loadCredits(), apiKeys: loadApiKeys() };
}

// The view for the URL hash, with its data loaded once per entry rather than on every render, so use() can wait on it.
// Every hash goes through here, so entering the account view again (after search, a purchase or #credits) reloads it.
let current: { hash: string; view: View } | undefined;

export function loadView(hash: string): View {
	if (current?.hash !== hash) current = { hash, view: load(hash) };
	return current.view;
}
