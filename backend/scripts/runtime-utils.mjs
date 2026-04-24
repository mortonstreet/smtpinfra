import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export const env = { ...process.env }

const RUNTIME_MIGRATION_MODE_ALIASES = {
  off: new Set(['0', 'false', 'no', 'off', 'disabled']),
  'best-effort': new Set(['best-effort', 'best_effort', 'try', 'warn', 'optional']),
  required: new Set(['1', 'true', 'yes', 'on', 'required', 'require', 'strict']),
}

export const parseRuntimeMigrationMode = (
  value,
  defaultMode = 'off',
) => {
  const raw = value?.trim()
  if (!raw) {
    return defaultMode
  }

  const normalized = raw.toLowerCase()

  for (const [mode, aliases] of Object.entries(RUNTIME_MIGRATION_MODE_ALIASES)) {
    if (aliases.has(normalized)) {
      return mode
    }
  }

  console.warn(
    `[runtime-utils] Ignoring invalid RUN_RUNTIME_MIGRATIONS=${value}; expected one of off, best-effort, required, true, or false.`,
  )
  return defaultMode
}

export const resolveExistingPath = (...candidates) => {
  for (const candidate of candidates) {
    const absolutePath = resolve(candidate)
    if (existsSync(absolutePath)) {
      return absolutePath
    }
  }

  return null
}

const hasRuntimeDbConfig = [
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_NAME',
].every((key) => Boolean(env[key]))

export const redactDatabaseUrl = (value) => {
  try {
    const url = new URL(value)
    if (url.password) {
      url.password = '***'
    }
    return url.toString()
  } catch {
    return '<invalid DATABASE_URL>'
  }
}

export const resolveDatabaseUrl = () => {
  if (!hasRuntimeDbConfig) {
    return env.DATABASE_URL
  }

  let runtimeUrl

  try {
    runtimeUrl = new URL(env.DATABASE_URL ?? 'postgresql://localhost')
  } catch {
    runtimeUrl = new URL('postgresql://localhost')
  }

  runtimeUrl.protocol = 'postgresql:'
  runtimeUrl.hostname = env.DB_HOST
  runtimeUrl.port = env.DB_PORT
  runtimeUrl.username = env.DB_USER
  runtimeUrl.password = env.DB_PASSWORD
  runtimeUrl.pathname = `/${env.DB_NAME}`

  return runtimeUrl.toString()
}

export const resolveRuntimePaths = () => ({
  prismaCliEntry: resolveExistingPath(
    'node_modules/prisma/build/index.js',
    'backend/node_modules/prisma/build/index.js',
  ),
  prismaSchemaPath: resolveExistingPath(
    'prisma/schema.prisma',
    'shared/db/prisma/schema.prisma',
  ),
  serverEntry: resolveExistingPath(
    'dist/server.mjs',
    'backend/dist/server.mjs',
  ),
})

export const isPrismaBaselineError = (message = '') =>
  message.includes('P3005') ||
  /database schema is not empty/i.test(message)
