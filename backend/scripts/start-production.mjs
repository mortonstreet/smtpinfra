import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'

const env = { ...process.env }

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

const resolveExistingPath = (...candidates) => {
  for (const candidate of candidates) {
    const absolutePath = resolve(candidate)
    if (existsSync(absolutePath)) {
      return absolutePath
    }
  }

  return null
}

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

const startBackgroundStep = (command, args, name) => {
  console.log(
    `[start-production] Starting ${name}: ${command} ${args.join(' ')}`,
  )

  const child = spawn(command, args, {
    env,
    stdio: 'inherit',
  })

  child.on('error', (error) => {
    console.warn(`[start-production] ${name} failed to start: ${error.message}`)
  })

  child.on('exit', (code, signal) => {
    if (signal) {
      console.warn(`[start-production] ${name} exited from signal ${signal}`)
      return
    }

    if (code === 0) {
      console.log(`[start-production] ${name} completed successfully`)
      return
    }

    console.warn(`[start-production] ${name} exited with code ${code ?? 1}`)
  })

  return child
}

console.log(`[start-production] Starting backend: ${serverEntry}`)
const server = spawn('node', [serverEntry], {
  env,
  stdio: 'inherit',
})

server.on('error', (error) => {
  console.error(
    `[start-production] Backend process failed to start: ${error.message}`,
  )
  process.exit(1)
})

let migrationProcess = null

if (prismaCliEntry && prismaSchemaPath) {
  migrationProcess = startBackgroundStep(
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

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    killChild(migrationProcess, signal)
    server.kill(signal)
  })
}

server.on('exit', (code) => {
  killChild(migrationProcess)
  process.exit(code ?? 0)
})
