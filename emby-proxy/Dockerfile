ARG DOCKER_MIRROR=
FROM ${DOCKER_MIRROR:+${DOCKER_MIRROR}/library/}node:22-alpine

ARG GIT_SHA=unknown
LABEL org.opencontainers.image.revision=$GIT_SHA
WORKDIR /app
COPY --chown=node:node --chmod=0400 server.cjs ./server.cjs

EXPOSE 13016
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=6 \
  CMD wget -qO- http://127.0.0.1:13016/healthz || exit 1

USER node
CMD ["node", "server.cjs"]
