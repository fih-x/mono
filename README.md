# mono

## Prerequisites

Node 20+ with Corepack (`corepack enable` once, which provides the pnpm version pinned in package.json) and Docker (with Compose).

## Set up once

```sh
pnpm install
cp .env.example .env                      # then fill in the values; KEYS_DIR points at your key files
mkdir -p .keys
for f in mysql-root-password mysql-migrate-password mysql-app-password database-token; do openssl rand -hex 24 > .keys/$f.txt; done
```

Every secret is a file in `KEYS_DIR` (`./.keys` in `.env.example`, gitignored); `pnpm run dev` lists any that are missing:

| File | Where it comes from |
|---|---|
| `mysql-root-password.txt`, `mysql-migrate-password.txt`, `mysql-app-password.txt`, `database-token.txt` | Generated locally by the command above. |
| `google-client-id.txt`, `google-client-secret.txt` | Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application), with the authorized redirect URI `http://localhost:<PORT>/api/auth/oauth/google/callback` (`PORT` from `.env`). |
| `creem-test-api-key.txt`, `creem-test-webhook-secret.txt` | Creem dashboard in test mode: the API key, and the signing secret of a webhook pointing at `/api/credits/webhook`. |
| `keenable-api-key.txt` | Keenable dashboard → API keys. |
| `anthropic-api-key.txt` | console.anthropic.com → API keys (`ANTHROPIC_MODEL` in `.env` names the model). |

## Run

```sh
pnpm run dev
```

This starts MySQL in Docker, provisions and migrates it, runs database, api and back in watch mode and rebuilds front and
landing on change. Open http://localhost:8020 (`PORT` in `.env`).

To run the whole stack in containers instead: `docker compose up --build` (set `INTERNAL_NET` and `DEFAULT_NET` in `.env`
to free private /24 prefixes; each checkout on one machine needs its own). back is published on 127.0.0.1 only: put a
reverse proxy in front that overwrites `X-Forwarded-For` with the client's address (nginx:
`proxy_set_header X-Forwarded-For $remote_addr;`; Caddy does this by default), because rate limits count per client
address. back believes that header only from the host hop (the default network's gateway) and api only from back.
Without such a proxy, all clients share one address.

## Stop and reset

- Ctrl-C stops the node services; MySQL keeps running for the next start (`docker compose -f compose.dev.yml stop` stops it).
- `docker compose -f compose.dev.yml down -v` removes MySQL and its data: the next `pnpm run dev` starts from an empty database.
