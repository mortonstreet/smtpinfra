import { Pool } from 'pg'
import { DB } from '@shared/db/src'
import { Kysely, PostgresDialect } from 'kysely'
import { config } from '@/config'
import prismaClientPkg from '@prisma/client'
import logger from '@/lib/logger'

const { PrismaClient } = prismaClientPkg

const pool = new Pool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  max: config.db.poolMax,
  connectionTimeoutMillis: config.db.connectionTimeoutMs,
  idleTimeoutMillis: config.db.idleTimeoutMs,
  allowExitOnIdle: true,
})

/**
 * An idle connection dying must not kill the process.
 *
 * `Pool` is an EventEmitter, and Node throws on an unhandled 'error' event. A
 * pooled connection that the server closes — which Supabase's pooler does
 * routinely to idle clients — emits exactly that, so without this listener the
 * whole process exits with "Connection terminated unexpectedly" and a stack
 * ending in `throw er; // Unhandled 'error' event`.
 *
 * That is not theoretical: it killed a rotation partway through creating 360
 * mailboxes, during a step slow enough for connections to go idle between
 * writes. In the API it would take the server down the same way, for the same
 * reason, at a moment nobody is watching.
 *
 * pg replaces the dead connection on the next acquire, so logging is the
 * correct response — the query that needed it will fail and be retried by its
 * caller, rather than taking everything else with it.
 */
pool.on('error', (error) => {
  logger.error(
    { err: error },
    'Idle Postgres client errored; pool will replace it',
  )
})

const dialect = new PostgresDialect({ pool })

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
