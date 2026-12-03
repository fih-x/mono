import { api, getJson } from './api.ts';

// A region the user researches, with its own chat (/api/projects). The id is a decimal string; region is the user's text.
export type Project = { id: string; region: string; createdAt: string };

export function listProjects(): Promise<Project[]> {
	return getJson('/api/projects');
}

export function projectChat(id: string): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
	return getJson(`/api/projects/${encodeURIComponent(id)}/chat`);
}

// The project the region page shows. A region from the landing prompt makes a new one, and the address then names it, so
// a reload reopens it instead of making another; ?project= reopens one; neither, or a project that is not the user's,
// gives undefined, and the page lists the projects instead.
export async function projectFor(params: URLSearchParams): Promise<Project | undefined> {
	const region = params.get('region');
	if (region !== null) {
		const res = await api('POST', '/api/projects', { region });
		if (!res.ok) return undefined;
		const project: Project = await res.json();
		history.replaceState(null, '', `${location.pathname}?project=${encodeURIComponent(project.id)}`);
		return project;
	}
	return (await listProjects()).find((project) => project.id === params.get('project'));
}
