# Compile TypeScript and Next on the build host. Cross-platform QEMU builds can
# fail while running the compiler. Only runtime native modules use the target.
ARG DOCKER_MIRROR
ARG NODE_IMAGE=node:22-slim
FROM --platform=$BUILDPLATFORM ${DOCKER_MIRROR:+${DOCKER_MIRROR}/library/}${NODE_IMAGE} AS builder
WORKDIR /app
ARG NPM_REGISTRY=https://registry.npmjs.org
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/workflow/package.json packages/workflow/
RUN npm config set registry "$NPM_REGISTRY" && npm ci --no-fund --no-audit

ARG GIT_SHA=unknown
ARG MEDIA_TRACK_ALLOWED_ORIGINS
ENV MEDIA_TRACK_ALLOWED_ORIGINS=${MEDIA_TRACK_ALLOWED_ORIGINS}
ENV NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN printf '%s\n' "$GIT_SHA" > /app/BUILD_COMMIT && npm run build:web && \
    rm -rf apps/web/.next/standalone/node_modules/@img \
           apps/web/.next/standalone/node_modules/better-sqlite3/build

# Identical install steps reuse the same cache when host and target match.
# Next traces the host binaries into standalone, so replace both sets below.
ARG DOCKER_MIRROR
ARG NODE_IMAGE
FROM ${DOCKER_MIRROR:+${DOCKER_MIRROR}/library/}${NODE_IMAGE} AS target
WORKDIR /app
ARG NPM_REGISTRY=https://registry.npmjs.org
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/workflow/package.json packages/workflow/
RUN npm config set registry "$NPM_REGISTRY" && npm ci --no-fund --no-audit

ARG DOCKER_MIRROR
ARG NODE_IMAGE
FROM ${DOCKER_MIRROR:+${DOCKER_MIRROR}/library/}${NODE_IMAGE} AS runner
WORKDIR /app
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.revision=$GIT_SHA
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1 SCOUT_CONTAINER=1 SCOUT_REVISION=${GIT_SHA}
COPY --chown=node:node --from=builder /app/apps/web/.next/standalone ./
COPY --chown=node:node --from=target /app/node_modules/@img ./node_modules/@img
COPY --chown=node:node --from=target /app/node_modules/better-sqlite3/build/Release/better_sqlite3.node ./node_modules/better-sqlite3/build/Release/better_sqlite3.node
COPY --chown=node:node --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --chown=node:node --from=builder /app/apps/web/public ./apps/web/public
COPY --chown=node:node --from=builder /app/scripts/reset-password.mjs ./scripts/reset-password.mjs
COPY --from=builder /app/BUILD_COMMIT ./BUILD_COMMIT
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
