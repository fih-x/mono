import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { BlockList, isIPv6 } from "node:net";
import { parseStatements } from "./statements.ts";
import type { Statement } from "./statements.ts";

export type Outcome = { results: unknown[] } | { error: string; statement: number };
export type Execute = (statements: Statement[]) => Promise<Outcome>;

const MAX_BODY_BYTES = 1 << 20;
const INTERNAL_ADDRESSES = new BlockList();
INTERNAL_ADDRESSES.addSubnet("127.0.0.0", 8, "ipv4");
INTERNAL_ADDRESSES.addSubnet("10.0.0.0", 8, "ipv4");
INTERNAL_ADDRESSES.addSubnet("172.16.0.0", 12, "ipv4");
INTERNAL_ADDRESSES.addSubnet("192.168.0.0", 16, "ipv4");
INTERNAL_ADDRESSES.addAddress("::1", "ipv6");
INTERNAL_ADDRESSES.addSubnet("fc00::", 7, "ipv6");

export function assertInternalAddress(host: string) {
  if (!INTERNAL_ADDRESSES.check(host, isIPv6(host) ? "ipv6" : "ipv4")) throw new Error(`${host} is not an internal address`);
}

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

async function readBody(request: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  return size <= MAX_BODY_BYTES ? Buffer.concat(chunks).toString("utf8") : undefined;
}

function send(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

async function handle(request: IncomingMessage, response: ServerResponse, tokenDigest: Buffer, execute: Execute) {
  const authorization = request.headers.authorization;
  if (authorization === undefined || !authorization.startsWith("Bearer ") || !timingSafeEqual(digest(authorization.slice(7)), tokenDigest)) {
    return send(response, 401, { error: "unauthorized" });
  }
  if (request.method !== "POST" || request.url !== "/v1/statements") return send(response, 404, { error: "not_found" });
  const body = await readBody(request);
  if (body === undefined) return send(response, 413, { error: "too_large" });
  const statements = parseStatements(JSON.parse(body));
  if (statements === undefined) return send(response, 400, { error: "invalid_request" });
  const outcome = await execute(statements);
  send(response, "results" in outcome ? 200 : 422, outcome);
}

export function createDatabaseServer(token: string, execute: Execute) {
  const tokenDigest = digest(token);
  return createServer((request, response) => {
    const start = performance.now();
    handle(request, response, tokenDigest, execute)
      .catch((error: unknown) => {
        if (error instanceof SyntaxError) return send(response, 400, { error: "invalid_request" });
        console.error(`internal error: ${String((error as { code?: unknown }).code)}`);
        send(response, 500, { error: "internal" });
      })
      .then(() => console.log(`${response.statusCode} ${Math.round(performance.now() - start)}ms`));
  });
}
