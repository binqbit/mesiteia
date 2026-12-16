# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
WORKDIR /app

FROM base AS ui
COPY apps/web/package*.json apps/web/
RUN npm ci --prefix apps/web --no-audit --no-fund
COPY apps/web apps/web
COPY libs/common libs/common
RUN npm run build --prefix apps/web

FROM base AS server
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY apps/backend apps/backend
COPY apps/worker apps/worker
COPY libs libs
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=server /app/package.json ./
COPY --from=server /app/node_modules node_modules
COPY --from=server /app/dist dist
COPY --from=ui /app/apps/web/dist apps/web/dist
USER node
EXPOSE 3000
CMD ["node", "dist/apps/backend/main.js"]
