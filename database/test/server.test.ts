import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, mock, test } from "node:test";
import { assertInternalAddress, createDatabaseServer } from "../src/server.ts";
import type { Statement } from "../src/statements.ts";

const TOKEN = "token-sentinel";
const PARAM = "param-sentinel";
const LOGS: string[] = [];
const CALLS: Statement[][] = [];

mock.method(console, "log", (line: string) => LOGS.push(line));
mock.method(console, "error", (line: string) => LOGS.push(line));
const server = createDatabaseServer(TOKEN, async (statements) => {
  CALLS.push(statements);
  if (statements[0]?.sql === "THROW") throw Object.assign(new Error(`lost ${PARAM}`), { code: "ECONNRESET" });
  return statements[0]?.sql === "FAIL" ? { error: "ER_DUP_ENTRY", statement: 0 } : { results: [{ rows: [] }] };
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
after(() => server.close());
const ENDPOINT = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/statements`;

async function post(body: string, authorization = `Bearer ${TOKEN}`) {
  const response = await fetch(ENDPOINT, { method: "POST", headers: { authorization }, body });
  return [response.status, await response.json()];
}

const statements = (sql: string) => JSON.stringify({ statements: [{ sql, params: [PARAM] }] });

test("missing or wrong tokens get 401 before any statement runs", async () => {
  assert.deepEqual(await post(statements("SELECT ?"), ""), [401, { error: "unauthorized" }]);
  assert.deepEqual(await post(statements("SELECT ?"), "Bearer wrong-sentinel"), [401, { error: "unauthorized" }]);
  assert.equal(CALLS.length, 0);
});

test("oversized, malformed and invalid bodies are rejected before any statement runs", async () => {
  assert.deepEqual(await post("x".repeat((1 << 20) + 1)), [413, { error: "too_large" }]);
  assert.deepEqual(await post("{"), [400, { error: "invalid_request" }]);
  assert.deepEqual(await post(JSON.stringify({ statements: [{ sql: "SELECT ?", params: [{}] }] })), [400, { error: "invalid_request" }]);
  assert.equal(CALLS.length, 0);
});

test("outcomes map to 200, 422 and 500", async () => {
  assert.deepEqual(await post(statements("SELECT ?")), [200, { results: [{ rows: [] }] }]);
  assert.deepEqual(await post(statements("FAIL")), [422, { error: "ER_DUP_ENTRY", statement: 0 }]);
  assert.deepEqual(await post(statements("THROW")), [500, { error: "internal" }]);
});

test("logs carry no token, params or error messages", () => {
  assert.ok(LOGS.includes("internal error: ECONNRESET"));
  for (const sentinel of [TOKEN, "wrong-sentinel", PARAM]) assert.ok(!LOGS.join("\n").includes(sentinel), sentinel);
});

test("only internal addresses may be bound", () => {
  for (const host of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "::1", "fd00::1"]) assertInternalAddress(host);
  for (const host of ["0.0.0.0", "::", "8.8.8.8", "172.32.0.1", "localhost"]) assert.throws(() => assertInternalAddress(host), host);
});
