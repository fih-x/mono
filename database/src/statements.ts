export type Param = string | number | boolean | null;
export type Statement = { sql: string; params: Param[] };

const MAX_STATEMENTS = 32;
const MAX_SQL_LENGTH = 10_000;
const MAX_PARAMS = 1000;

function isParam(value: unknown) {
  return value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
}

function isStatement(value: unknown): value is Statement {
  return (
    typeof value === "object" &&
    value !== null &&
    "sql" in value &&
    typeof value.sql === "string" &&
    value.sql.length <= MAX_SQL_LENGTH &&
    "params" in value &&
    Array.isArray(value.params) &&
    value.params.length <= MAX_PARAMS &&
    value.params.every(isParam)
  );
}

export function parseStatements(body: unknown): Statement[] | undefined {
  if (typeof body !== "object" || body === null || !("statements" in body)) return undefined;
  const statements = body.statements;
  if (!Array.isArray(statements) || statements.length < 1 || statements.length > MAX_STATEMENTS || !statements.every(isStatement)) return undefined;
  return statements;
}
