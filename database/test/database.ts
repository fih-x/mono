import { after } from "node:test";
import { fileURLToPath } from "node:url";
import { createConnection } from "mysql2/promise";
import { mysqlOptions, secret } from "../src/env.ts";
import { migrate } from "../src/migrate.ts";
import { provision } from "../src/provision.ts";

export const TEST_DATABASE = `mono_test_${process.pid}`;
const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

export async function connectTestDatabase() {
  const connection = await createConnection({ ...mysqlOptions(), multipleStatements: true });
  await connection.query(`CREATE DATABASE ${TEST_DATABASE}`);
  await connection.changeUser({ database: TEST_DATABASE });
  after(async () => {
    await connection.query(`DROP DATABASE ${TEST_DATABASE}`);
    await connection.query("DELETE FROM mysql.db WHERE Db = ?; DELETE FROM mysql.tables_priv WHERE Db = ?; DELETE FROM mysql.columns_priv WHERE Db = ?; FLUSH PRIVILEGES", [
      TEST_DATABASE,
      TEST_DATABASE,
      TEST_DATABASE,
    ]);
    await connection.end();
  });
  return connection;
}

export async function connectAs(user: string, passwordFile: string) {
  return createConnection({ ...mysqlOptions(), user, password: secret(passwordFile), database: TEST_DATABASE });
}

export async function connectMigratedAsApp() {
  const root = await connectTestDatabase();
  await provision(root, TEST_DATABASE, secret("MYSQL_MIGRATE_PASSWORD_FILE"), secret("MYSQL_APP_PASSWORD_FILE"));
  await migrate(root, MIGRATIONS_DIR);
  const app = await connectAs("mono_app", "MYSQL_APP_PASSWORD_FILE");
  after(() => app.end());
  return app;
}
