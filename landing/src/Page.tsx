import { globeFrames } from './globe.ts';

const GLOBE = globeFrames().join('\n');
// The design's 16px line icons, as in front's Icon.tsx.
const PAPERCLIP = 'M14.2933 7.36667L8.16667 13.4933C7.4161 14.2439 6.39812 14.6656 5.33667 14.6656C4.27521 14.6656 3.25723 14.2439 2.50667 13.4933C1.7561 12.7428 1.33444 11.7248 1.33444 10.6633C1.33444 9.60188 1.7561 8.5839 2.50667 7.83333L8.22 2.12C8.72038 1.61874 9.39938 1.33678 10.1076 1.33616C10.8159 1.33553 11.4954 1.61629 11.9967 2.11667C12.4979 2.61704 12.7799 3.29605 12.7805 4.00431C12.7811 4.71257 12.5004 5.39207 12 5.89333L6.27333 11.6067C6.02315 11.8569 5.68382 11.9974 5.33 11.9974C4.97618 11.9974 4.63685 11.8569 4.38667 11.6067C4.13648 11.3565 3.99593 11.0172 3.99593 10.6633C3.99593 10.3095 4.13648 9.97019 4.38667 9.72L10.0467 4.06667';
const ARROW_RIGHT = 'M3.33333 8H12.6667M8 3.33333L12.6667 8L8 12.6667';

function Icon({ d }: { d: string }) {
	return (
		<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.16667" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<path d={d} />
		</svg>
	);
}

// Rendered once at build time to static HTML; back replaces {{PRODUCT_NAME}} when serving it. The prompt hands its region to the app's first step.
export function Page() {
	return (
		<html lang="en">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<title>{'{{PRODUCT_NAME}}'}</title>
				<link rel="stylesheet" href="/style.css" />
			</head>
			<body>
				<nav aria-label="account">
					<a href="/app/sign-in">Sign in</a>
					<a href="/app/sign-up">Sign up</a>
				</nav>
				<main>
					<hgroup>
						<h1>{'{{PRODUCT_NAME}}'}</h1>
						<p>bingusbogus</p>
					</hgroup>
					<div className="globe" aria-hidden="true"><pre>{GLOBE}</pre></div>
					<form action="/app/region" method="get">
						<label htmlFor="region">find the site for your next idea to flourish?</label>
						<div className="composer">
							<textarea id="region" name="region" rows={1} placeholder="Describe the region you plan to build in, e.g. northern Switzerland near Zurich" required />
							<div className="actions">
								<a href="/app/region" className="icon-button" aria-label="attach briefs in the app"><Icon d={PAPERCLIP} /></a>
								<span className="hint">region</span>
								<button>Start <Icon d={ARROW_RIGHT} /></button>
							</div>
						</div>
					</form>
				</main>
			</body>
		</html>
	);
}
