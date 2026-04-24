import { spawn } from 'node:child_process'
import {
  env,
  isPrismaBaselineError,
  parseRuntimeMigrationMode,
  redactDatabaseUrl,
  resolveDatabaseUrl,
  resolveRuntimePaths,
} from './runtime-utils.mjs'

const REQUIRED_PRODUCTION_ENV = [
  [
    'ENCRYPTION_KEY',
    'Generate one with `openssl rand -hex 32` and keep it stable across deploys.',
  ],
  {
    keys: ['BETTER_AUTH_SECRET', 'BETTER_AUTH_TOKEN'],
    message:
      'Set BETTER_AUTH_SECRET with `openssl rand -base64 32`. BETTER_AUTH_TOKEN is accepted as a legacy alias.',
  },
]

const runtimeMigrationMode = parseRuntimeMigrationMode(
  env.RUN_RUNTIME_MIGRATIONS,
  'off',
)

const resolvedDatabaseUrl = resolveDatabaseUrl()

const validateProductionEnv = () => {
  if (env.NODE_ENV !== 'production') {
    return
  }

  const missing = REQUIRED_PRODUCTION_ENV.filter((requirement) => {
    if (Array.isArray(requirement)) {
      const [key] = requirement
      return !env[key]?.trim()
    }

    return requirement.keys.every((key) => !env[key]?.trim())
  })

  if (missing.length === 0) {
    return
  }

  console.error(
    '[start-production] Missing required production environment variables:',
  )

  for (const requirement of missing) {
    if (Array.isArray(requirement)) {
      const [key, help] = requirement
      console.error(`[start-production] - ${key}: ${help}`)
      continue
    }

    console.error(
      `[start-production] - ${requirement.keys.join(' or ')}: ${
        requirement.message
      }`,
    )
  }

  process.exit(1)
}

validateProductionEnv()
const { prismaCliEntry, prismaSchemaPath, serverEntry } = resolveRuntimePaths()

if (!resolvedDatabaseUrl) {
  console.error(
    '[start-production] Missing DATABASE_URL and DB_* runtime database config.',
  )
  process.exit(1)
}

if (!serverEntry) {
  console.error(
    '[start-production] Could not locate the built backend entrypoint.',
  )
  process.exit(1)
}

if (env.DATABASE_URL && env.DATABASE_URL !== resolvedDatabaseUrl) {
  console.warn(
    `[start-production] Overriding DATABASE_URL for migrations to match DB_* runtime config: ${redactDatabaseUrl(
      resolvedDatabaseUrl,
    )}`,
  )
}

env.DATABASE_URL = resolvedDatabaseUrl

const killChild = (child, signal = 'SIGTERM') => {
  if (!child || child.killed) {
    return
  }

  try {
    child.kill(signal)
  } catch {}
}

let activeChild = null

const runStep = (command, args, name) =>
  new Promise((resolveStep, rejectStep) => {
    console.log(
      `[start-production] Starting ${name}: ${command} ${args.join(' ')}`,
    )

    const child = spawn(command, args, {
      env,
      stdio: 'inherit',
    })

    activeChild = child

    child.on('error', (error) => {
      if (activeChild === child) {
        activeChild = null
      }

      rejectStep(
        new Error(
          `[start-production] ${name} failed to start: ${error.message}`,
        ),
      )
    })

    child.on('exit', (code, signal) => {
      if (activeChild === child) {
        activeChild = null
      }

      if (signal) {
        rejectStep(
          new Error(`[start-production] ${name} exited from signal ${signal}`),
        )
        return
      }

      if (code === 0) {
        console.log(`[start-production] ${name} completed successfully`)
        resolveStep()
        return
      }

      rejectStep(
        new Error(`[start-production] ${name} exited with code ${code ?? 1}`),
      )
    })
  })

const startServer = () => {
  console.log(`[start-production] Starting backend: node ${serverEntry}`)

  const server = spawn('node', [serverEntry], {
    env,
    stdio: 'inherit',
  })

  activeChild = server

  server.on('error', (error) => {
    console.error(
      `[start-production] Backend process failed to start: ${error.message}`,
    )
    process.exit(1)
  })

  server.on('exit', (code, signal) => {
    if (activeChild === server) {
      activeChild = null
    }

    if (signal) {
      console.warn(`[start-production] Backend exited from signal ${signal}`)
      process.exit(0)
      return
    }

    process.exit(code ?? 0)
  })
}

const explainRuntimeMigrationFailure = (error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(message)

  if (isPrismaBaselineError(message)) {
    console.warn(
      '[start-production] Prisma reported P3005 because this database already has tables but no Prisma migration baseline. Keep RUN_RUNTIME_MIGRATIONS=off for the web process, baseline the production database separately, and run `node scripts/run-production-migrations.mjs deploy` as a release step once the baseline is in place.',
    )
    return
  }

  console.warn(
    '[start-production] Runtime migrations failed. Continuing startup only makes sense if the deployed code is compatible with the current database schema.',
  )
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    killChild(activeChild, signal)
  })
}

const main = async () => {
  console.log(
    `[start-production] Runtime migrations mode: ${runtimeMigrationMode}`,
  )

  if (runtimeMigrationMode === 'off') {
    console.warn(
      '[start-production] Skipping runtime migrations because RUN_RUNTIME_MIGRATIONS is off. Run Prisma migrations as a one-off release step before deploying schema-dependent code.',
    )
  } else if (prismaCliEntry && prismaSchemaPath) {
    try {
      await runStep(
        'node',
        [prismaCliEntry, 'migrate', 'deploy', '--schema', prismaSchemaPath],
        'runtime migrations',
      )
    } catch (error) {
      if (runtimeMigrationMode === 'required') {
        throw error
      }

      explainRuntimeMigrationFailure(error)
      console.warn(
        '[start-production] Continuing startup because RUN_RUNTIME_MIGRATIONS is set to best-effort. Run `node scripts/run-production-migrations.mjs deploy` as a separate release step before relying on schema changes.',
      )
    }
  } else {
    const missing = [
      !prismaCliEntry ? 'Prisma CLI entrypoint' : null,
      !prismaSchemaPath ? 'Prisma schema' : null,
    ]
      .filter(Boolean)
      .join(' and ')

    const message = `[start-production] ${
      runtimeMigrationMode === 'required'
        ? 'Runtime migrations are required but'
        : 'Skipping runtime migrations because'
    } ${missing} could not be located.`

    if (runtimeMigrationMode === 'required') {
      throw new Error(message)
    }

    console.warn(message)
  }

  startServer()
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
