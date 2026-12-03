import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStatements } from "../src/statements.ts";

const VALID = { sql: "SELECT ?", params: ["a", 1, true, null] };

test("parseStatements accepts scalar params and rejects everything else", () => {
  assert.deepEqual(parseStatements({ statements: [VALID] }), [VALID]);
  for (const body of [
    null,
    {},
    { statements: [] },
    { statements: Array(33).fill(VALID) },
    { statements: [{ sql: "SELECT 1" }] },
    { statements: [{ sql: "x".repeat(10_001), params: [] }] },
    { statements: [{ sql: "SELECT ?", params: Array(1001).fill(1) }] },
    { statements: [{ sql: "SELECT ?", params: [{ id: 1 }] }] },
    { statements: [{ sql: "SELECT ?", params: [[1]] }] },
    JSON.parse('{"statements":[{"sql":"SELECT ?","params":[1e999]}]}'),
  ]) {
    assert.equal(parseStatements(body), undefined, JSON.stringify(body)?.slice(0, 80));
  }
});
