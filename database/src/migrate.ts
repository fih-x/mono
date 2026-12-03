import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Connection, RowDataPacket } from "mysql2/promise";

export async function migrate(connection: Connection, dir: string): Promise<string[]> {
  await connection.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(255) PRIMARY KEY, applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))",
  );
  const [rows] = await connection.query<RowDataPacket[]>("SELECT version FROM schema_migrations");
  const appliedVersions = new Set(rows.map((row) => row["version"]));
  const pendingVersions = (await readdir(dir)).filter((file) => file.endsWith(".sql") && !appliedVersions.has(file)).sort();
  for (const version of pendingVersions) {
    await connection.query(await readFile(join(dir, version), "utf8"));
    await connection.execute("INSERT INTO schema_migrations (version) VALUES (?)", [version]);
  }
  return pendingVersions;
}
