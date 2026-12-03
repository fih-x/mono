# Node 22 strips the TypeScript types itself, so the image runs src/ as is: no build step, no tsx, production deps only.
FROM node:22.23.5-slim AS deps
WORKDIR /app
RUN corepack enable
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY landing/package.json landing/
COPY front/package.json front/
COPY api/package.json api/
COPY database/package.json database/
COPY back/package.json back/
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter api
FROM node:22.23.5-slim
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/api/node_modules api/node_modules
COPY api/package.json api/
COPY api/src api/src
USER node
CMD ["node", "api/src/server.ts"]
