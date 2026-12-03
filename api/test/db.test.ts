import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createDb } from '../src/db.ts';

test('db returns a rejected statement as a value and throws on other failures', async () => {
	const db = createDb('http://database.test', 'database-token');
	mock.method(globalThis, 'fetch', async () => Response.json({ error: 'ER_DUP_ENTRY', statement: 1 }, { status: 422 }));
	assert.deepEqual(await db([]), { ok: false, code: 'ER_DUP_ENTRY', statement: 1 });
	mock.method(globalThis, 'fetch', async () => Response.json({ error: 'internal' }, { status: 500 }));
	await assert.rejects(db([]), /database answered 500 internal/);
});
