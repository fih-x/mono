import { api, getJson } from './api.ts';

// A region the user researches, with its own conversation (/api/projects). The id is a decimal string; region is the user's text.
export type Project = { id: string; region: string; createdAt: string };

// Undefined when api refused the region (empty or over 500 characters).
export async function createProject(region: string): Promise<Project | undefined> {
	const res = await api('POST', '/api/projects', { region });
	return res.ok ? res.json() : undefined;
}

export function listProjects(): Promise<Project[]> {
	return getJson('/api/projects');
}

// The conversation of a project; without one, api holds the account's newest project's.
export function chatPath(project: string | null): string {
	return project === null ? '/api/chat' : `/api/chat?project=${encodeURIComponent(project)}`;
}

// The project's own region page: its id picks the conversation, its region fills the brief.
export function projectHref(project: Project): string {
	return `/app/region?${new URLSearchParams({ project: project.id, region: project.region })}`;
}
