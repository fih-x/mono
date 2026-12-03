import assert from "node:assert/strict";
import { test } from "node:test";
import { secret } from "../src/env.ts";
import { provision } from "../src/provision.ts";
import { connectAs, connectTestDatabase, TEST_DATABASE } from "./database.ts";

test("migrate user runs DDL and grants; app user gets only what it is granted", async () => {
  const root = await connectTestDatabase();
  await provision(root, TEST_DATABASE, secret("MYSQL_MIGRATE_PASSWORD_FILE"), secret("MYSQL_APP_PASSWORD_FILE"));
  const migrator = await connectAs("mono_migrate", "MYSQL_MIGRATE_PASSWORD_FILE");
  await migrator.query("CREATE TABLE t (n INT)");
  await migrator.query("GRANT SELECT ON t TO 'mono_app'@'%'");
  await migrator.end();
  const app = await connectAs("mono_app", "MYSQL_APP_PASSWORD_FILE");
  await app.query("SELECT n FROM t");
  await assert.rejects(app.query("INSERT INTO t VALUES (1)"), { code: "ER_TABLEACCESS_DENIED_ERROR" });
  await assert.rejects(app.query("DROP TABLE t"), { code: "ER_TABLEACCESS_DENIED_ERROR" });
  await assert.rejects(app.query("CREATE TABLE u (n INT)"), { code: "ER_TABLEACCESS_DENIED_ERROR" });
  await app.end();
});
