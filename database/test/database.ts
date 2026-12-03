import { after } from "node:test";
import { createConnection } from "mysql2/promise";
import { mysqlOptions, secret } from "../src/env.ts";

export const TEST_DATABASE = `mono_test_${process.pid}`;

export async function connectTestDatabase() {
  const connection = await createConnection({ ...mysqlOptions(), multipleStatements: true });
  await connection.query(`CREATE DATABASE ${TEST_DATABASE}`);
  await connection.changeUser({ database: TEST_DATABASE });
  after(async () => {
    await connection.query(`DROP DATABASE ${TEST_DATABASE}`);
    await connection.query("DELETE FROM mysql.db WHERE Db = ?; DELETE FROM mysql.tables_priv WHERE Db = ?; FLUSH PRIVILEGES", [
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
