# Builds front and landing with the dev tooling, then serves them with back, which needs nothing beyond Node.
FROM node:22.23.5-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY landing/package.json landing/
COPY front/package.json front/
COPY api/package.json api/
COPY database/package.json database/
COPY back/package.json back/
RUN npm ci --ignore-scripts
COPY front front
COPY landing landing
RUN npm run build -w front && npm run build -w landing

FROM node:22.23.5-slim
WORKDIR /app
COPY back/package.json back/
COPY back/src back/src
COPY --from=build /app/front/dist front/dist
COPY --from=build /app/landing/dist landing/dist
USER node
CMD ["node", "back/src/main.ts"]
