import { defineConfig } from 'vitest/config'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    // The config module validates process.env at import time, so anything
    // that transitively imports it needs these present. Dummy values only -
    // tests must never reach a real database or Redis.
    env: {
      NODE_ENV: 'test',
      REDIS_URL: 'redis://localhost:6379',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/test',
      DB_HOST: 'localhost',
      DB_PORT: '5432',
      DB_USER: 'postgres',
      DB_PASSWORD: 'postgres',
      DB_NAME: 'test',
      FRONTEND_URL: 'http://localhost:3000',
      BACKEND_URL: 'http://localhost:8000',
      JWT_SECRET: 'test-jwt-secret',
      WEBHOOK_API_KEY: 'test-webhook-key',
      SENTRY_DSN: 'https://test@test.ingest.sentry.io/0',
      BETTERSTACK_TOKEN: 'test-token',
      BETTERSTACK_HOST: 'test.betterstack.local',
      STRIPE_SECRET_KEY: 'sk_test_stub',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_stub',
      STRIPE_WEBHOOK_SECRET: 'whsec_test_stub',
    },
  },
  resolve: {
    alias: {
      '@': resolve(root, 'src'),
      '@shared': resolve(root, '../shared'),
    },
  },
})
