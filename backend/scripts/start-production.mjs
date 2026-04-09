import { spawn, spawnSync } from 'node:child_process'

const env = { ...process.env }

const hasRuntimeDbConfig = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'].every(
  (key) => Boolean(env[key]),
)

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

if (!resolvedDatabaseUrl) {
  console.error('[start-production] Missing DATABASE_URL and DB_* runtime database config.')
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

const runStep = (command, args) => {
  const result = spawnSync(command, args, {
    env,
    stdio: 'inherit',
  })

  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

runStep('pnpm', ['--filter', '@shared/db', 'db:generate'])
runStep('pnpm', ['--filter', '@shared/db', 'db:deploy'])

const server = spawn('node', ['backend/dist/server.mjs'], {
  env,
  stdio: 'inherit',
})

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    server.kill(signal)
  })
}

server.on('exit', (code) => {
  process.exit(code ?? 0)
})
