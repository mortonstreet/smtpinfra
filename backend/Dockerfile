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

# Create a pruned production deployment
RUN pnpm --filter backend deploy --prod --legacy /app/prod

# Copy the generated Prisma client to prod (pnpm stores it inside the virtual store)
RUN mkdir -p /app/prod/node_modules/.prisma && \
    cp -r $(find /app/node_modules/.pnpm -path "*/node_modules/.prisma/client" -type d | head -1) /app/prod/node_modules/.prisma/

# Production stage
FROM node:20-alpine AS runner

# Install openssl for Prisma runtime
RUN apk add --no-cache openssl

WORKDIR /app

# Copy production deployment from builder
COPY --from=builder /app/prod/package.json ./package.json
COPY --from=builder /app/prod/node_modules ./node_modules
COPY --from=builder /app/backend/dist ./dist
COPY backend/scripts/start-production.mjs ./scripts/start-production.mjs
COPY shared/db/prisma ./prisma

# Set environment
ENV NODE_ENV=production
ENV PORT=8000

EXPOSE 8000

CMD ["node", "scripts/start-production.mjs"]
