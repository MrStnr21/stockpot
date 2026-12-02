# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 The stockpot authors

# Update the tag and multi-platform index digest with packageManager in package.json.
FROM oven/bun:1.4.3@sha256:ec06c3b6cea04192ae6770c434f668ca41d343ad19fa6472216c7b48be39c598 AS base
WORKDIR /app

FROM base AS manifests
COPY package.json bun.lock bunfig.toml ./
COPY packages/app/package.json ./packages/app/
COPY packages/ui/package.json ./packages/ui/
COPY tools/package.json ./tools/
# COPY keeps the checkout's modes, which are owner-only after a clone under a restrictive umask, and
# the server runs as another user. Give read access to everything copied from the checkout.
RUN chmod -R a+rX /app

FROM manifests AS build
RUN bun install --frozen-lockfile --ignore-scripts
COPY packages/app/astro.config.ts packages/app/svelte.config.js packages/app/tsconfig.json ./packages/app/
COPY packages/app/src/ ./packages/app/src/
COPY packages/app/public/ ./packages/app/public/
COPY packages/ui/src/ ./packages/ui/src/
# The build copies migrations and public files into dist with their modes.
RUN chmod -R a+rX packages/app/src packages/app/public packages/ui/src && bun run build

FROM manifests AS production-dependencies
RUN bun install --frozen-lockfile --ignore-scripts --production
COPY LICENSE THIRD_PARTY_NOTICES.md ./
RUN chmod a+r LICENSE THIRD_PARTY_NOTICES.md

FROM base AS runtime
ENV HOST=0.0.0.0 \
    PORT=4321 \
    NODE_ENV=production \
    STOCKPOT_DATA_DIR=/data \
    TZ=UTC

COPY --from=production-dependencies /app/LICENSE /app/THIRD_PARTY_NOTICES.md /app/package.json ./
COPY --from=production-dependencies /app/node_modules/ ./node_modules/
# Workspace directories include any nested dependencies left by the hoisted install.
COPY --from=production-dependencies /app/packages/app/ ./packages/app/
COPY --from=production-dependencies /app/packages/ui/ ./packages/ui/
COPY --from=production-dependencies /app/tools/ ./tools/
COPY --from=build /app/packages/app/dist/ ./packages/app/dist/

RUN install -d -m 0700 -o 1000 -g 1000 /data
VOLUME ["/data"]
EXPOSE 4321/tcp
WORKDIR /app/packages/app
USER 1000:1000

# The probe is for the server in this container, so a proxy configured for outbound calls must not take it.
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
    CMD ["bun", "-e", "import { env } from 'bun'; env.NO_PROXY = env.no_proxy = '127.0.0.1'; try { const response = await fetch('http://127.0.0.1:' + env.PORT + '/healthz', { redirect: 'error', signal: AbortSignal.timeout(4000) }); process.exit(response.status === 200 ? 0 : 1); } catch { process.exit(1); }"]

ENTRYPOINT ["bun", "dist/server/entry.mjs"]
CMD []
