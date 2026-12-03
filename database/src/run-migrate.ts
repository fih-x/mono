import { fileURLToPath } from "node:url";
import { createConnection } from "mysql2/promise";
import { env, mysqlOptions } from "./env.ts";
import { migrate } from "./migrate.ts";

const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

const connection = await createConnection({ ...mysqlOptions(), database: env("MYSQL_DATABASE"), multipleStatements: true });
console.log(`applied migrations: ${(await migrate(connection, MIGRATIONS_DIR)).join(", ")}`);
await connection.end();
