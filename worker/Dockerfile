# Kancode runner: one Cloud Run Job execution per agent run.
# Build context is the repository root (it needs ../shared).
FROM node:26-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
     git ca-certificates curl jq ripgrep python3 python3-pip python3-venv build-essential \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY worker/package.json worker/package-lock.json ./
RUN npm ci --omit=dev
COPY shared ./shared
COPY worker/src ./worker/src

RUN mkdir -p /workspace && chown node:node /workspace /app
USER node
ENV NODE_ENV=production \
    WORKDIR=/workspace/repo \
    HOME=/home/node \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    DISABLE_AUTOUPDATER=1

CMD ["node", "worker/src/index.ts"]
