import { after } from "node:test";
import { createConnection } from "mysql2/promise";
import { mysqlOptions } from "../src/env.ts";

export const TEST_DATABASE = `mono_test_${process.pid}`;

export async function connectTestDatabase() {
  const connection = await createConnection({ ...mysqlOptions(), multipleStatements: true });
  await connection.query(`CREATE DATABASE ${TEST_DATABASE}`);
  await connection.changeUser({ database: TEST_DATABASE });
  after(async () => {
    await connection.query(`DROP DATABASE ${TEST_DATABASE}`);
    await connection.end();
  });
  return connection;
}
