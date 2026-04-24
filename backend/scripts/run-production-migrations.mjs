import { spawn } from 'node:child_process'
import {
  env,
  redactDatabaseUrl,
  resolveDatabaseUrl,
  resolveRuntimePaths,
} from './runtime-utils.mjs'

const command = (process.argv[2] ?? 'deploy').trim().toLowerCase()

const COMMAND_ARGS = {
  deploy: ['migrate', 'deploy'],
  status: ['migrate', 'status'],
}

if (!Object.hasOwn(COMMAND_ARGS, command)) {
  console.error(
    `[run-production-migrations] Unsupported command "${command}". Use "deploy" or "status".`,
  )
  process.exit(1)
}

const resolvedDatabaseUrl = resolveDatabaseUrl()
const { prismaCliEntry, prismaSchemaPath } = resolveRuntimePaths()

if (!resolvedDatabaseUrl) {
  console.error(
    '[run-production-migrations] Missing DATABASE_URL and DB_* runtime database config.',
  )
  process.exit(1)
}

if (!prismaCliEntry || !prismaSchemaPath) {
  const missing = [
    !prismaCliEntry ? 'Prisma CLI entrypoint' : null,
    !prismaSchemaPath ? 'Prisma schema' : null,
  ]
    .filter(Boolean)
    .join(' and ')

  console.error(
    `[run-production-migrations] Could not locate ${missing}.`,
  )
  process.exit(1)
}

if (env.DATABASE_URL && env.DATABASE_URL !== resolvedDatabaseUrl) {
  console.warn(
    `[run-production-migrations] Overriding DATABASE_URL for Prisma to match DB_* runtime config: ${redactDatabaseUrl(
      resolvedDatabaseUrl,
    )}`,
  )
}

env.DATABASE_URL = resolvedDatabaseUrl

const args = [...COMMAND_ARGS[command], '--schema', prismaSchemaPath]

console.log(
  `[run-production-migrations] Running Prisma ${args.join(' ')} with schema ${prismaSchemaPath}`,
)

const child = spawn('node', [prismaCliEntry, ...args], {
  env,
  stdio: 'inherit',
})

child.on('error', (error) => {
  console.error(
    `[run-production-migrations] Failed to start Prisma CLI: ${error.message}`,
  )
  process.exit(1)
})

child.on('exit', (code, signal) => {
  if (signal) {
    console.error(
      `[run-production-migrations] Prisma command exited from signal ${signal}`,
    )
    process.exit(1)
    return
  }

  if (code === 0) {
    console.log('[run-production-migrations] Prisma command completed successfully')
    process.exit(0)
    return
  }

  console.error(
    `[run-production-migrations] Prisma command exited with code ${code ?? 1}`,
  )
  console.warn(
    '[run-production-migrations] If Prisma reported P3005, this database needs a one-time baseline before migrate deploy can own it.',
  )
  console.warn(
    '[run-production-migrations] Keep RUN_RUNTIME_MIGRATIONS=off on the web process until that baseline is complete.',
  )
  process.exit(code ?? 1)
})
