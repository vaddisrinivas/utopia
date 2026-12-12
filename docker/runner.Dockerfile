# The always-on runner. Build from the repo root:  docker build -f docker/runner.Dockerfile -t utopia-runner .
# Run:  docker run --read-only --tmpfs /tmp -v runner-data:/data -e UTOPIA_RELAY=https://relay.example utopia-runner     (or: docker compose -f docker/compose.yml up runner)
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force

FROM node:22-slim
ENV NODE_ENV=production UTOPIA_STORE=/data/store.json UTOPIA_HEALTH_PORT=8788
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY package.json brand.json ./
COPY scripts/runner.mts scripts/
COPY packages packages
COPY src src
COPY apps apps
COPY packs packs
COPY test/stubs test/stubs
COPY assets assets
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
# The runner serves /health on 127.0.0.1 only: 200 after a good pass, 503 after a failed or missed one.
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:8788/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node_modules/.bin/tsx", "scripts/runner.mts"]
