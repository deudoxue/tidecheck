FROM node:24-bookworm-slim AS builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
COPY lib ./lib
COPY api ./api
RUN npm run build

FROM node:24-bookworm-slim AS runner

RUN apt-get update \
  && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core fonts-liberation \
  && fc-cache -f \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY server.js ./
COPY api ./api
COPY lib ./lib
COPY src ./src
COPY scripts ./scripts

RUN install -d -m 0700 -o node -g node /var/cache/tidecheck \
  && chown -R node:node /app

ENV NODE_ENV=production
ENV TIDECHECK_CACHE_DIR=/var/cache/tidecheck

USER node
EXPOSE 3000

CMD ["node", "server.js"]
