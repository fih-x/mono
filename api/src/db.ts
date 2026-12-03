export type Param = string | number | boolean | null;
export type Statement = { sql: string; params: Param[] };
// Values are column values; JSON columns arrive parsed (reports.sources is an array of URLs).
export type Row = Record<string, Param | Param[]>;
// rows for SELECT; affectedRows and insertId for writes.
export type Result = { rows?: Row[]; affectedRows?: number; insertId?: string };
// A rejected statement (422: duplicate key, constraint) is a value; anything else throws.
export type Outcome = { ok: true; results: Result[] } | { ok: false; code: string; statement: number };
export type Db = (statements: Statement[]) => Promise<Outcome>;

export function createDb(url: string, token: string): Db {
	return async (statements) => {
		const response = await fetch(`${url}/v1/statements`, {
			method: 'POST',
			headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
			body: JSON.stringify({ statements }),
		});
		const body = (await response.json()) as { results: Result[]; error: string; statement: number };
		if (response.status === 422) return { ok: false, code: body.error, statement: body.statement };
		if (!response.ok) throw new Error(`database answered ${response.status} ${body.error}`);
		return { ok: true, results: body.results };
	};
}

export async function selectRows(db: Db, sql: string, params: Param[]): Promise<Row[]> {
	const outcome = await db([{ sql, params }]);
	if (!outcome.ok) throw new Error(`select rejected: ${outcome.code}`);
	return outcome.results[0]?.rows ?? [];
}
