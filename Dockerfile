FROM node:24-bookworm-slim AS base
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit
COPY tsconfig.json ./
COPY apps apps
COPY packages packages
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/app/data/caixa.sqlite
RUN install -d -o node -g node -m 0700 /app/data
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY package.json ./
COPY apps/api apps/api
COPY packages packages
COPY scripts/admin.ts scripts/backup.ts scripts/
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","apps/api/server.ts"]
