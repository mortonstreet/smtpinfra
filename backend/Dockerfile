# Build stage
FROM node:20-alpine AS builder

# Install pnpm and openssl for Prisma
RUN corepack enable && corepack prepare pnpm@10.19.0 --activate
RUN apk add --no-cache openssl

WORKDIR /app

# Copy workspace configuration first
COPY pnpm-workspace.yaml package.json tsconfig.json ./
COPY pnpm-lock.yaml* ./

# Copy package.json files for all workspaces
COPY backend/package.json ./backend/
COPY shared/db/package.json ./shared/db/
COPY shared/types/package.json ./shared/types/

# Install dependencies
RUN pnpm install --frozen-lockfile

# Copy all source code
COPY backend/ ./backend/
COPY shared/ ./shared/

# Generate Prisma client
RUN pnpm --filter @shared/db db:generate

# Build backend
RUN pnpm --filter backend build

# Production stage
FROM node:20-alpine AS runner

# Install openssl for Prisma runtime
RUN apk add --no-cache openssl

WORKDIR /app

# Copy built files and dependencies
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/backend/package.json ./
COPY --from=builder /app/node_modules ./node_modules

# Set environment
ENV NODE_ENV=production
ENV PORT=8000

EXPOSE 8000

CMD ["node", "dist/server.mjs"]
