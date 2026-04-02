# syntax=docker/dockerfile:1

# Checks Lineage and builds its .vsix in a fixed Linux environment. The GitHub workflows run this
# build, and it works the same way on any computer with Docker:
#
#   docker build --output type=local,dest=out .   runs every check, then writes out/lineage-<version>.vsix
#   docker build --target checks .                 runs the checks only
#
# Each stage starts from the one before it, so a failing check stops the build before packaging.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base

# git: Lineage and its tests run it. xvfb and the libraries: VS Code, for the integration tests.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates git xauth xvfb \
    libasound2 libatk-bridge2.0-0 libatk1.0-0 libcups2 libdrm2 libgbm1 libgtk-3-0 \
    libnss3 libsecret-1-0 libxkbfile1 libxss1 \
  && rm -rf /var/lib/apt/lists/*

# The pnpm version that "packageManager" in package.json names.
COPY package.json /tmp/package.json
RUN npm install --global "$(node -p "require('/tmp/package.json').packageManager")" \
  && rm /tmp/package.json

# VS Code doesn't run as root without extra flags, so everything below runs as the image's "node" user.
USER node
WORKDIR /home/node/lineage

FROM base AS deps

COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,target=/home/node/.cache/pnpm-store,uid=1000,gid=1000 \
  pnpm install --frozen-lockfile --store-dir /home/node/.cache/pnpm-store

FROM deps AS checks

COPY --chown=node:node . .
RUN pnpm run lint && pnpm run typecheck && pnpm test
# The integration tests start VS Code, which needs a display: xvfb-run gives it a virtual one.
# The VS Code they download stays in a build cache, out of the image.
RUN --mount=type=cache,target=/home/node/lineage/.vscode-test,uid=1000,gid=1000 \
  xvfb-run -a pnpm run test:integration

FROM checks AS package

RUN pnpm run package

# Only the .vsix, so `docker build --output` writes just that file.
FROM scratch AS vsix

COPY --from=package /home/node/lineage/*.vsix /
