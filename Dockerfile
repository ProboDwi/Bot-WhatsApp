# ─── Build stage ──────────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

# Install dependensi build (sharp memerlukan libvips)
RUN apk add --no-cache python3 make g++ libvips-dev

COPY package*.json ./
RUN npm ci --omit=dev

# ─── Runtime stage ────────────────────────────────────────────────────────────
FROM node:22-alpine

WORKDIR /app

# Install ffmpeg dan dependensi runtime sharp
RUN apk add --no-cache \
    ffmpeg \
    libvips \
    tini

# Salin dependensi dari builder
COPY --from=builder /app/node_modules ./node_modules

# Salin source code
COPY . .

# Direktori data dan tmp sebagai volume agar persisten
RUN mkdir -p /app/data /app/tmp && \
    chown -R node:node /app

# Jalankan sebagai non-root user
USER node

# Gunakan tini sebagai init process (handle SIGCHLD dengan benar)
ENTRYPOINT ["/sbin/tini", "--"]

CMD ["node", "index.js"]

# Healthcheck sederhana — cek proses masih jalan
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD pgrep -f "node index.js" || exit 1
