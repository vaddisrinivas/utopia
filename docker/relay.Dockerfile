# The sync relay. Build from the repo root:  docker build -f docker/relay.Dockerfile -t utopia-relay .
# Run:  docker run --read-only --tmpfs /tmp -v relay-data:/data -p 8787:8787 utopia-relay     (or: docker compose -f docker/compose.yml up relay)
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force

FROM node:22-slim
ENV NODE_ENV=production RELAY_DIR=/data
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY package.json brand.json ./
COPY scripts/relay.mts scripts/
COPY packages packages
COPY src src
# Data is a volume, owned by the unprivileged user; nothing else is written (run with --read-only).
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:8787/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node_modules/.bin/tsx", "scripts/relay.mts", "8787"]
