import { globeFrames } from './globe.ts';

const GLOBE = globeFrames().join('\n');
// The design's 16px Lucide icons, as in front's Icon.tsx, scaled to a 16px grid.
const PAPERCLIP = 'M14.2933 7.36667L8.16667 13.4933C7.4161 14.2439 6.39812 14.6656 5.33667 14.6656C4.27521 14.6656 3.25723 14.2439 2.50667 13.4933C1.7561 12.7428 1.33444 11.7248 1.33444 10.6633C1.33444 9.60188 1.7561 8.5839 2.50667 7.83333L8.22 2.12C8.72038 1.61874 9.39938 1.33678 10.1076 1.33616C10.8159 1.33553 11.4954 1.61629 11.9967 2.11667C12.4979 2.61704 12.7799 3.29605 12.7805 4.00431C12.7811 4.71257 12.5004 5.39207 12 5.89333L6.27333 11.6067C6.02315 11.8569 5.68382 11.9974 5.33 11.9974C4.97618 11.9974 4.63685 11.8569 4.38667 11.6067C4.13648 11.3565 3.99593 11.0172 3.99593 10.6633C3.99593 10.3095 4.13648 9.97019 4.38667 9.72L10.0467 4.06667';
const ARROW_UP = 'M3.33333 8L8 3.33333L12.6667 8M8 12.6667V3.33333';

function Icon({ d }: { d: string }) {
	return (
		<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
				<header>
					<span className="logo">{'{{PRODUCT_NAME}}'}</span>
					<nav aria-label="account">
						<a href="/app/sign-in">Sign in</a>
						<a href="/app/sign-up">Sign up</a>
					</nav>
				</header>
				<main>
					<form action="/app/region" method="get">
						<hgroup>
							<p className="label">Site selection · from region to report</p>
							<h1><label htmlFor="region">Where will your next idea flourish?</label></h1>
						</hgroup>
						<div className="composer">
							<textarea id="region" name="region" rows={1} placeholder="Describe the region, e.g. within 40 km of Zurich" required />
							<input type="hidden" name="new" value="1" />
							<div className="actions">
								<a href="/app/region" className="icon-button" aria-label="attach briefs in the app"><Icon d={PAPERCLIP} /></a>
								<span className="label hint">region</span>
								<button aria-label="start"><Icon d={ARROW_UP} /></button>
							</div>
						</div>
					</form>
					<div className="globe" aria-hidden="true"><pre>{GLOBE}</pre></div>
				</main>
			</body>
		</html>
	);
}
