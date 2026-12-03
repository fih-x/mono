import { createPool } from "mysql2/promise";
import type { Pool, PoolOptions, ResultSetHeader } from "mysql2/promise";
import type { Outcome } from "./server.ts";
import type { Statement } from "./statements.ts";

export function createDatabasePool(options: PoolOptions) {
  const pool = createPool({ ...options, supportBigNumbers: true, bigNumberStrings: true, dateStrings: true });
  pool.on("connection", (connection) => connection.query("SET time_zone = '+00:00'"));
  return pool;
}

export function createExecutor(pool: Pool) {
  return async (statements: Statement[]): Promise<Outcome> => {
    const connection = await pool.getConnection();
    const results = [];
    try {
      await connection.beginTransaction();
      for (const { sql, params } of statements) {
        const [result] = await connection.execute(sql, params);
        const header = result as ResultSetHeader;
        results.push(Array.isArray(result) ? { rows: result } : { affectedRows: header.affectedRows, insertId: String(header.insertId) });
      }
      await connection.commit();
      return { results };
    } catch (error) {
      await connection.rollback();
      if (typeof (error as { sqlState?: unknown }).sqlState !== "string") throw error;
      return { error: String((error as { code?: unknown }).code), statement: results.length };
    } finally {
      connection.release();
    }
  };
}
