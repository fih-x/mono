# mono

## Local development

```sh
cp .env.example .env        # then adjust; secrets are files in KEYS_DIR (default ./.keys)
docker compose up -d        # MySQL 8.4 on 127.0.0.1
npm run dev                 # provision + migrate, then database, api and back in watch mode on http://localhost:8020
```

KEYS_DIR must contain: `mysql-root-password.txt`, `mysql-migrate-password.txt`, `mysql-app-password.txt`, `database-token.txt`,
`google-client-id.txt`, `google-client-secret.txt`, `github-client-id.txt`, `github-client-secret.txt`,
`creem-test-api-key.txt`, `creem-test-webhook-secret.txt`. `npm run dev` lists any that are missing.
