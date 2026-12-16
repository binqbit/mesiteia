# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
WORKDIR /app

# Install only locked runtime packages in a clean layer. Pruning the compiler
# layer can fail on rootless overlay filesystems and invalidates the cache on edits.
FROM base AS dependencies
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# Shared TypeScript contracts import dependencies from the repository root.
FROM dependencies AS ui
COPY apps/web/package*.json apps/web/
RUN npm ci --prefix apps/web --no-audit --no-fund
COPY apps/web apps/web
COPY libs/common libs/common
# Public files copied by Vite can inherit a private checkout umask.
RUN npm run build --prefix apps/web && chmod -R a+rX apps/web/dist

FROM base AS server
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY apps/backend apps/backend
COPY apps/worker apps/worker
COPY libs libs
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=server --chmod=0644 /app/package.json ./
COPY --from=dependencies /app/node_modules node_modules
COPY --from=server /app/dist dist
COPY --from=ui /app/apps/web/dist apps/web/dist
USER node
EXPOSE 3000
CMD ["node", "dist/apps/backend/main.js"]
