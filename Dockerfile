# ── Stage 1: Build React client ───────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Install client dependencies and build
COPY client/package*.json ./client/
RUN cd client && npm ci

COPY client/ ./client/
RUN cd client && npm run build

# ── Stage 2: Production server ────────────────────────────────────────────────
FROM node:20-alpine AS runner

WORKDIR /app

# Install server dependencies
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev

# Copy server source
COPY server/ ./server/

# Copy built client
COPY --from=builder /app/client/dist ./client/dist

# Create database directory
RUN mkdir -p /app/database

# Expose port
EXPOSE 3001

ENV NODE_ENV=production
ENV PORT=3001

# Mount point for persistent SQLite data
VOLUME ["/app/database"]

CMD ["node", "server/server.js"]
