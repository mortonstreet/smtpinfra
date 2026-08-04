import '@/lib/load-env'
import { db } from '@/lib/db'

async function main() {
  // Read current config
  const rows = await db
    .selectFrom('server')
    .select(['id', 'hostname', 'imapConfig'])
    .execute()

  for (const row of rows) {
    const cfg = row.imapConfig as Record<string, unknown> | null
    if (!cfg) continue

    const fixed = {
      ...cfg,
      host: typeof cfg.host === 'string' ? cfg.host.trim() : cfg.host,
      username:
        typeof cfg.username === 'string' ? cfg.username.trim() : cfg.username,
      password:
        typeof cfg.password === 'string' ? cfg.password.trim() : cfg.password,
    }

    await db
      .updateTable('server')
      .set({ imapConfig: JSON.stringify(fixed) })
      .where('id', '=', row.id)
      .execute()

    console.log('Fixed imapConfig for server:', row.hostname)
    console.log(JSON.stringify(fixed, null, 2))
  }
}

void main()
  .then(() => {
    process.exit(0)
  })
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
