import type { Project } from '../projects.ts';

// The user's projects, newest first, each opening its region page; the region is the user's text and renders as text.
export function Projects({ projects }: { projects: Project[] }) {
	return (
		<div className="body stack">
			<h1>Projects</h1>
			{projects.length === 0 ? <p>No projects yet. <a href="/">Describe a region</a> to start one.</p> : (
				<ul className="cards">
					{projects.map((project) => (
						<li key={project.id} className="card">
							<a className="title" href={`/app/region?project=${encodeURIComponent(project.id)}`}>{project.region}</a>
							<span className="mono muted">{new Date(project.createdAt).toLocaleDateString()}</span>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
