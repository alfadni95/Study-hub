# Study Hub — one container: Next.js app + LibreOffice (PowerPoint → PDF) + ffmpeg.

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ---- all dependencies (for building) ----
# Build tools, in case a native module (better-sqlite3) has no ready-made binary to download.
FROM base AS builder
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

FROM builder AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
COPY scripts ./scripts
RUN npm ci

# ---- build ----
FROM deps AS build
COPY . .
RUN npm run build

# ---- production dependencies only ----
FROM builder AS prod-deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
COPY scripts ./scripts
RUN npm ci --omit=dev

# ---- final image ----
FROM base AS run
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-impress ffmpeg ghostscript qpdf openssl \
      fonts-noto-core fonts-noto-ui-core fonts-liberation fonts-dejavu-core \
      fonts-crosextra-carlito fonts-crosextra-caladea fonts-hosny-amiri \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    DATA_DIR=/data \
    TZ=Asia/Riyadh \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    HOME=/tmp

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/public/pdfjs ./public/pdfjs
COPY --from=build /app/.next ./.next
COPY --from=build /app/src/generated ./src/generated
COPY package.json next.config.ts prisma.config.ts ./
COPY prisma ./prisma
COPY src/i18n ./src/i18n
COPY scripts/long-uploads.cjs ./scripts/long-uploads.cjs
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /data && chown node:node /data

VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node_modules/.bin/next", "start"]
