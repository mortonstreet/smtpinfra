import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'

const env = { ...process.env }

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

const parseBooleanEnv = (key, defaultValue) => {
  const value = env[key]
  if (!value?.trim()) {
    return defaultValue
  }

  const normalized = value.trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false
  }

  console.warn(
    `[start-production] Ignoring invalid ${key}=${value}; expected true or false.`,
  )
  return defaultValue
}

const runRuntimeMigrations = parseBooleanEnv('RUN_RUNTIME_MIGRATIONS', false)

const hasRuntimeDbConfig = [
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_NAME',
].every((key) => Boolean(env[key]))

const redactDatabaseUrl = (value) => {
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

const resolveDatabaseUrl = () => {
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

const resolveExistingPath = (...candidates) => {
  for (const candidate of candidates) {
    const absolutePath = resolve(candidate)
    if (existsSync(absolutePath)) {
      return absolutePath
    }
  }

  return null
}

validateProductionEnv()

const prismaCliEntry = resolveExistingPath(
  'node_modules/prisma/build/index.js',
  'backend/node_modules/prisma/build/index.js',
)

const prismaSchemaPath = resolveExistingPath(
  'prisma/schema.prisma',
  'shared/db/prisma/schema.prisma',
)

const serverEntry = resolveExistingPath(
  'dist/server.mjs',
  'backend/dist/server.mjs',
)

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

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    killChild(activeChild, signal)
  })
}

const main = async () => {
  if (!runRuntimeMigrations) {
    console.warn(
      '[start-production] Skipping runtime migrations because RUN_RUNTIME_MIGRATIONS is not true. Run Prisma migrations as a one-off release step before deploying schema-dependent code.',
    )
  } else if (prismaCliEntry && prismaSchemaPath) {
    await runStep(
      'node',
      [prismaCliEntry, 'migrate', 'deploy', '--schema', prismaSchemaPath],
      'runtime migrations',
    )
  } else {
    const missing = [
      !prismaCliEntry ? 'Prisma CLI entrypoint' : null,
      !prismaSchemaPath ? 'Prisma schema' : null,
    ]
      .filter(Boolean)
      .join(' and ')

    console.warn(
      `[start-production] Skipping runtime migrations because ${missing} could not be located.`,
    )
  }

  startServer()
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
