import type { Connection } from "mysql2/promise";

export async function provision(connection: Connection, database: string, migratePassword: string, appPassword: string) {
  await connection.query("CREATE DATABASE IF NOT EXISTS ??", [database]);
  await connection.query("CREATE USER IF NOT EXISTS 'mono_migrate'@'%' IDENTIFIED BY ?", [migratePassword]);
  await connection.query("CREATE USER IF NOT EXISTS 'mono_app'@'%' IDENTIFIED BY ?", [appPassword]);
  await connection.query("GRANT ALL ON ??.* TO 'mono_migrate'@'%' WITH GRANT OPTION", [database]);
}
