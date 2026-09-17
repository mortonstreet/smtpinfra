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
    },
  },
  resolve: {
    alias: {
      '@': resolve(root, 'src'),
      '@shared': resolve(root, '../shared'),
    },
  },
})
