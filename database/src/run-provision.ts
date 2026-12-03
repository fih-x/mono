import { createConnection } from "mysql2/promise";
import { env, mysqlOptions, secret } from "./env.ts";
import { provision } from "./provision.ts";

const connection = await createConnection(mysqlOptions());
await provision(connection, env("MYSQL_DATABASE"), secret("MYSQL_MIGRATE_PASSWORD_FILE"), secret("MYSQL_APP_PASSWORD_FILE"));
await connection.end();
