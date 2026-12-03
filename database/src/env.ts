import { readFileSync } from "node:fs";

export function env(name: string): string {
  const value = process.env[name];
  if (value === undefined) throw new Error(`${name} is not set`);
  return value;
}

export function secret(name: string): string {
  return readFileSync(env(name), "utf8").trimEnd();
}

export function mysqlOptions() {
  return {
    host: env("MYSQL_HOST"),
    port: Number(env("MYSQL_PORT")),
    user: env("MYSQL_USER"),
    password: secret("MYSQL_PASSWORD_FILE"),
    serverPublicKey: readFileSync(env("MYSQL_PUBLIC_KEY_FILE"), "utf8"),
  };
}
