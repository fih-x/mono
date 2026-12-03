# Builds front and landing with the dev tooling, then serves them with back, which needs nothing beyond Node.
FROM node:22.23.5-slim AS build
WORKDIR /app
RUN corepack enable
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY landing/package.json landing/
COPY front/package.json front/
COPY globe/package.json globe/
COPY api/package.json api/
COPY database/package.json database/
COPY back/package.json back/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter mono --filter front --filter globe --filter landing
COPY front front
COPY globe globe
COPY landing landing
RUN pnpm --filter front run build && pnpm --filter landing run build

FROM node:22.23.5-slim
WORKDIR /app
COPY back/package.json back/
COPY back/src back/src
COPY --from=build /app/front/dist front/dist
COPY --from=build /app/landing/dist landing/dist
USER node
CMD ["node", "back/src/main.ts"]
