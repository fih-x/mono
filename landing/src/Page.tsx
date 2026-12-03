import { globeFrames } from './globe.ts';

const POINTS = [
	['Hard data:', 'zoning laws, foot traffic from major GIS providers, and climate, such as expected days above a certain temperature.'],
	['Fuzzy data:', 'reviews of nearby shops, travel blogs and online sentiment.'],
	['One conclusive report:', "both sources combined into insight you couldn't integrate like this before."],
];
const GLOBE = globeFrames().join('\n');

// Rendered once at build time to static HTML; back replaces {{PRODUCT_NAME}} when serving it.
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
					<span className="name">{'{{PRODUCT_NAME}}'}</span>
					<nav>
						<a href="/app/sign-in">Sign in</a>
						<a href="/app/sign-up" className="primary">Sign up</a>
					</nav>
				</header>
				<main>
					<div className="globe" aria-hidden="true"><pre>{GLOBE}</pre></div>
					<h1>Find the right location, with hard data and real-world sentiment in one report.</h1>
					<p className="lead">{'{{PRODUCT_NAME}}'} combines hard data and fuzzy data into a conclusive location report for your next store, new construction, datacenter or solar farm.</p>
					<a href="/app/sign-up" className="primary">Sign up</a>
					<ul>
						{POINTS.map(([label, text]) => (
							<li key={label}><strong>{label}</strong> {text}</li>
						))}
					</ul>
					<p className="example">Planning an ice cream shop? Weigh nearby reviews and foot traffic against zoning and the expected days above a certain temperature.</p>
					<p className="pricing">Fuzzy search is free. Reports pass on their third-party data costs plus a markup, or a minimum fee.</p>
				</main>
			</body>
		</html>
	);
}
