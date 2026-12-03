import { use } from 'react';
import type { Report, ReportSummary } from '../reports.ts';
import { Reply } from './Reply.tsx';

function date(iso: string): string {
	return new Date(iso).toLocaleDateString();
}

export function ReportList({ data }: { data: Promise<ReportSummary[]> }) {
	return (
		<>
			<h1>Reports</h1>
			<ul className="stack">
				{use(data).map((report) => (
					<li key={report.id} className="card"><a className="title" href={`#report/${report.id}`}>{report.query}</a><span className="muted">{report.price} credits, {report.status}, {date(report.createdAt)}</span></li>
				))}
			</ul>
		</>
	);
}

// The body is Markdown from api and renders through Reply: no raw HTML, unsafe links dropped.
export function ReportView({ data }: { data: Promise<Report> }) {
	const report = use(data);
	return (
		<>
			<h1>{report.query}</h1>
			<p className="muted">{report.status}, {report.price} credits, {date(report.createdAt)}</p>
			<section className="card">
				<h2 className="label muted">Sources</h2>
				<ul>{report.sources.map((url) => <li key={url}><code className="mono">{url}</code></li>)}</ul>
			</section>
			{report.body === null ? null : <div className="card reply"><Reply text={report.body} /></div>}
		</>
	);
}
