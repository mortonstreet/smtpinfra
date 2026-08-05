import { Pool } from 'pg'
import { DB } from '@shared/db/src'
import { Kysely, PostgresDialect } from 'kysely'
import { config } from '@/config'
import prismaClientPkg from '@prisma/client'
import logger from '@/lib/logger'

const { PrismaClient } = prismaClientPkg

const dialect = new PostgresDialect({
  pool: new Pool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    max: config.db.poolMax,
    connectionTimeoutMillis: config.db.connectionTimeoutMs,
    idleTimeoutMillis: config.db.idleTimeoutMs,
    allowExitOnIdle: true,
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
  runtimeUrl.searchParams.set(
    'connection_limit',
    String(config.db.prismaConnectionLimit),
  )
  runtimeUrl.searchParams.set(
    'pool_timeout',
    String(config.db.prismaPoolTimeoutSeconds),
  )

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
