# database

Database server.

## Local MySQL

```sh
docker run -d --name <name> -p 127.0.0.1:<port>:3306 \
  -v <keys>/mysql-root-password.txt:/run/secrets/mysql-root-password:ro \
  -e MYSQL_ROOT_PASSWORD_FILE=/run/secrets/mysql-root-password mysql:8.4
```

## Environment

Secrets are passed as file paths (`*_FILE`); trailing whitespace is stripped. `MYSQL_PUBLIC_KEY_FILE` pins the server's RSA key for password auth without TLS: `docker cp <name>:/var/lib/mysql/public_key.pem <path>`.

- `pnpm --filter database run provision`: `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_PUBLIC_KEY_FILE`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD_FILE` (root), `MYSQL_MIGRATE_PASSWORD_FILE`, `MYSQL_APP_PASSWORD_FILE`. Creates the database, `mono_migrate` (all privileges on it, may grant) and `mono_app` (privileges only from per-table grants in migrations).
- `pnpm --filter database run migrate`: `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_PUBLIC_KEY_FILE`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD_FILE` (migrate user).
- `pnpm --filter database start`: `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_PUBLIC_KEY_FILE`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD_FILE` (app user), `DATABASE_LISTEN_HOST` (loopback or private address only), `DATABASE_LISTEN_PORT`, `DATABASE_TOKEN_FILE`. Serves `POST /v1/statements`.
- `pnpm --filter database test`: the provision variables except `MYSQL_DATABASE`. Each test file creates and drops its own `mono_test_<pid>` schema.
