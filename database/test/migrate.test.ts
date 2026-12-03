import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { migrate } from "../src/migrate.ts";
import { connectTestDatabase } from "./database.ts";

const FIXTURE_DIR = fileURLToPath(new URL("migrations", import.meta.url));

test("migrate applies pending migrations in order, once", async () => {
  const connection = await connectTestDatabase();
  assert.deepEqual(await migrate(connection, FIXTURE_DIR), ["001_first.sql", "002_second.sql"]);
  assert.deepEqual(await migrate(connection, FIXTURE_DIR), []);
  const [rows] = await connection.query("SELECT n FROM second");
  assert.deepEqual(rows, [{ n: 2 }]);
});
