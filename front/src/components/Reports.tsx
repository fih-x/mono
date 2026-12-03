import { use } from 'react';
import type { Report, ReportSummary } from '../reports.ts';

function date(iso: string): string {
	return new Date(iso).toLocaleDateString();
}

export function ReportList({ data }: { data: Promise<ReportSummary[]> }) {
	return (
		<>
			<h1>Reports</h1>
			<ul>
				{use(data).map((report) => (
					<li key={report.id}><a href={`#report/${report.id}`}>{report.query}</a>, {report.price} credits, {report.status}, {date(report.createdAt)}</li>
				))}
			</ul>
		</>
	);
}

// The body is plain text from api and renders as a text node, never as HTML.
export function ReportView({ data }: { data: Promise<Report> }) {
	const report = use(data);
	return (
		<>
			<h1>{report.query}</h1>
			<p>{report.status}, {report.price} credits, {date(report.createdAt)}</p>
			<h2>Sources</h2>
			<ul>{report.sources.map((url) => <li key={url}><code>{url}</code></li>)}</ul>
			{report.body === null ? null : <pre className="report">{report.body}</pre>}
		</>
	);
}
