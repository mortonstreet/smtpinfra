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

# Regenerate the Prisma client directly inside the deployed node_modules.
# `pnpm deploy --legacy` produces a hoisted node_modules layout that is
# different from the isolated pnpm virtual store the client was originally
# generated into above, so copying the generated files by guessing a store
# path (the previous approach) is unreliable and has broken deploys before.
# Regenerating in place guarantees the client matches the actual deployed
# layout. Only the prisma-client-js generator is needed at runtime.
RUN mkdir -p /app/prod/prisma && cp shared/db/prisma/schema.prisma /app/prod/prisma/schema.prisma
RUN cd /app/prod && /app/backend/node_modules/.bin/prisma generate --generator prisma --schema=./prisma/schema.prisma

# Production stage
FROM node:20-alpine AS runner

# Install openssl for Prisma runtime
RUN apk add --no-cache openssl

WORKDIR /app

# Copy production deployment from builder
COPY --from=builder /app/prod/package.json ./package.json
COPY --from=builder /app/prod/node_modules ./node_modules
COPY --from=builder /app/backend/dist ./dist
COPY backend/scripts ./scripts
COPY shared/db/prisma ./prisma

# Set environment
ENV NODE_ENV=production

# The app listens on process.env.PORT when the platform provides it.
# 8000 is only the local/default port from backend config.
EXPOSE 8000

CMD ["node", "scripts/start-production.mjs"]
