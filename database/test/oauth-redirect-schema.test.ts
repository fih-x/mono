import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultSetHeader } from "mysql2/promise";
import { connectMigratedAsApp } from "./database.ts";

const GLOBE = "https://example.test/app/globe";

test("a code issued for /app/globe redeems only with that exact redirect_uri", async () => {
  const app = await connectMigratedAsApp();
  const [account] = await app.execute<ResultSetHeader>("INSERT INTO accounts (email, created_at) VALUES ('a@example.com', NOW())");
  await app.execute("INSERT INTO oauth_codes (code_hash, account_id, redirect_uri, code_challenge, auth_time, expires_at) VALUES (?, ?, ?, ?, NOW(), NOW() + INTERVAL 1 MINUTE)", ["c".repeat(64), account.insertId, GLOBE, "v".repeat(43)]);
  // The token step's statement: it issues a token only when the redirect_uri matches the one the code was issued for.
  const redeem = async (redirectUri: string, token: string) => {
    const [result] = await app.execute<ResultSetHeader>(
      "INSERT INTO access_tokens (token_hash, account_id, code_hash, auth_time, expires_at) SELECT ?, account_id, code_hash, auth_time, NOW() + INTERVAL 1 HOUR FROM oauth_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > NOW() AND code_challenge = ? AND redirect_uri = ?",
      [token.repeat(64), "c".repeat(64), "v".repeat(43), redirectUri],
    );
    return result.affectedRows;
  };
  for (const [variant, token] of [["https://example.test/APP/GLOBE", "a"], ["https://EXAMPLE.test/app/globe", "b"], [`${GLOBE} `, "d"]] as const) assert.equal(await redeem(variant, token), 0, variant);
  assert.equal(await redeem(GLOBE, "e"), 1);
});
