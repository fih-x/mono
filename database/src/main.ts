import { env, mysqlOptions, secret } from "./env.ts";
import { createDatabasePool, createExecutor } from "./execute.ts";
import { assertInternalAddress, createDatabaseServer } from "./server.ts";

const HOST = env("DATABASE_LISTEN_HOST");
assertInternalAddress(HOST);
const POOL = createDatabasePool({ ...mysqlOptions(), database: env("MYSQL_DATABASE") });
createDatabaseServer(secret("DATABASE_TOKEN_FILE"), createExecutor(POOL)).listen(Number(env("DATABASE_LISTEN_PORT")), HOST);
