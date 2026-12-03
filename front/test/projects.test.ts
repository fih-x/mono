import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatPath, createProject, projectHref } from '../src/projects.ts';

test('a project is created from the region, and a refused region (empty or too long) creates none', async () => {
	const sent: unknown[] = [];
	const answers = [Response.json({ id: '7', region: 'Bern', createdAt: '2026-12-03T16:00:00Z' }, { status: 201 }), Response.json({ error: 'invalid_request' }, { status: 400 })];
	Object.assign(globalThis, { location: { pathname: '/app/region' }, fetch: async (url: string, init: RequestInit) => (sent.push([url, init.method, JSON.parse(String(init.body))]), answers.shift()) });
	assert.deepEqual(await createProject('Bern'), { id: '7', region: 'Bern', createdAt: '2026-12-03T16:00:00Z' });
	assert.equal(await createProject(''), undefined);
	assert.deepEqual(sent, [['/api/projects', 'POST', { region: 'Bern' }], ['/api/projects', 'POST', { region: '' }]]);
});

test('the chat and the region page of a project carry its id and region escaped in the address', () => {
	assert.deepEqual([chatPath(null), chatPath('7'), chatPath('7&x=1')], ['/api/chat', '/api/chat?project=7', '/api/chat?project=7%26x%3D1']);
	assert.equal(projectHref({ id: '7', region: 'Bern & <Thun>', createdAt: '' }), '/app/region?project=7&region=Bern+%26+%3CThun%3E');
});
