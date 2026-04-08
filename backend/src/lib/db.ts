import { Pool } from 'pg'
import { DB } from '@shared/db/src'
import { Kysely, PostgresDialect } from 'kysely'
import { config } from '@/config'
import { PrismaClient } from '@prisma/client'
import logger from '@/lib/logger'

const dialect = new PostgresDialect({
  pool: new Pool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    max: 20,
  }),
})

export const db = new Kysely<DB>({
  dialect,
})

const buildPrismaRuntimeDatabaseUrl = () => {
  const runtimeUrl = new URL('postgresql://localhost')
  runtimeUrl.hostname = config.db.host
  runtimeUrl.port = String(config.db.port)
  runtimeUrl.username = config.db.user
  runtimeUrl.password = config.db.password
  runtimeUrl.pathname = `/${config.db.database}`

  try {
    const configuredUrl = new URL(config.databaseUrl)
    const configMismatch =
      configuredUrl.hostname !== runtimeUrl.hostname ||
      configuredUrl.port !== runtimeUrl.port ||
      configuredUrl.username !== runtimeUrl.username ||
      configuredUrl.pathname !== runtimeUrl.pathname

    if (configMismatch) {
      logger.warn(
        {
          configuredDatabaseHost: configuredUrl.hostname,
          runtimeDatabaseHost: runtimeUrl.hostname,
        },
        'DATABASE_URL does not match DB_* config; using DB_* for Prisma runtime',
      )
    }
  } catch {
    logger.warn(
      'Failed to parse DATABASE_URL; using DB_* config for Prisma runtime',
    )
  }

  return runtimeUrl.toString()
}

export const prisma_OnlyForBetterAuth = new PrismaClient({
  datasources: {
    db: {
      url: buildPrismaRuntimeDatabaseUrl(),
    },
  },
})
