import 'dotenv/config'
import { sql } from 'kysely'
import { db } from '@/lib/db'
import { decryptInboxCredentials } from '@/lib/inbox-credentials'
import {
  hashMailboxPassword,
  buildMaildir,
} from '@/services/mailbox-auth.service'

/**
 * Stand up the SQL userdb that Dovecot and Postfix read from.
 *
 * Applies targeted, additive DDL rather than `prisma migrate deploy`: this
 * database has no Prisma baseline, so a migrate run would try to reconcile the
 * whole schema and drop live tables. Everything here is CREATE ... IF NOT
 * EXISTS and is safe to re-run.
 *
 * Steps:
 *   --create-table   create mailbox_auth (idempotent)
 *   --backfill       populate it from existing inbox rows
 *   --create-role    create the read-only role mail servers connect as
 *   --verify         report row counts and drift against inbox
 *
 * With no flags it runs create-table, backfill and verify.
 *
 * Usage:
 *   pnpm --filter backend cli:setup-mailbox-auth -- --verify
 *   pnpm --filter backend cli:setup-mailbox-auth -- --create-table --backfill
 *   pnpm --filter backend cli:setup-mailbox-auth -- --create-role --role-password '<pw>'
 */
const createTable = async () => {
  await sql`
    CREATE TABLE IF NOT EXISTS mailbox_auth (
      email          TEXT PRIMARY KEY,
      domain         TEXT NOT NULL,
      "serverId"     TEXT NOT NULL,
      "passwordHash" TEXT NOT NULL,
      maildir        TEXT NOT NULL,
      active         BOOLEAN NOT NULL DEFAULT TRUE,
      "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `.execute(db)

  await sql`CREATE INDEX IF NOT EXISTS mailbox_auth_domain_idx ON mailbox_auth (domain)`.execute(
    db,
  )
  await sql`CREATE INDEX IF NOT EXISTS "mailbox_auth_serverId_idx" ON mailbox_auth ("serverId")`.execute(
    db,
  )
  await sql`CREATE INDEX IF NOT EXISTS mailbox_auth_active_idx ON mailbox_auth (active)`.execute(
    db,
  )

  // Deliberately not a hard FK to server: a mail server row being removed
  // should not silently drop auth rows out from under a running daemon.
  console.log('mailbox_auth table ready')
}

const backfill = async () => {
  const inboxes = await db
    .selectFrom('inbox')
    .select(['id', 'email', 'serverId', 'smtpCredentials'])
    .execute()

  let written = 0
  const skipped: string[] = []

  for (const inbox of inboxes) {
    const creds = decryptInboxCredentials(inbox.smtpCredentials) as Record<
      string,
      unknown
    > | null
    const password =
      creds && typeof creds === 'object'
        ? ((creds.password ?? creds.pass) as string | undefined)
        : undefined

    if (!password) {
      skipped.push(inbox.email)
      continue
    }

    const email = inbox.email.toLowerCase()
    const domain = email.split('@')[1]
    if (!domain) {
      skipped.push(inbox.email)
      continue
    }

    const passwordHash = await hashMailboxPassword(password)
    const now = new Date()

    await db
      .insertInto('mailbox_auth')
      .values({
        email,
        domain,
        serverId: inbox.serverId,
        passwordHash,
        maildir: buildMaildir(email),
        active: true,
        createdAt: now,
        updatedAt: now,
      })
      .onConflict((oc) =>
        oc.column('email').doUpdateSet({
          domain,
          serverId: inbox.serverId,
          passwordHash,
          maildir: buildMaildir(email),
          active: true,
          updatedAt: now,
        }),
      )
      .execute()

    written++
  }

  console.log(
    `backfill: wrote ${written}, skipped ${skipped.length} (no usable password)`,
  )
  for (const email of skipped.slice(0, 10)) console.log(`  skipped: ${email}`)
}

/**
 * The role mail servers authenticate as. It can read mailbox_auth and nothing
 * else, so a compromised mail server cannot reach organization data or the
 * encrypted credentials on the inbox table.
 */
const createRole = async (password: string) => {
  const role = 'smtpinfra_mailserver'

  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${sql.lit(role)}) THEN
        EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', ${sql.lit(role)}, ${sql.lit(password)});
      ELSE
        EXECUTE format('ALTER ROLE %I LOGIN PASSWORD %L', ${sql.lit(role)}, ${sql.lit(password)});
      END IF;
    END
    $$
  `.execute(db)

  await sql`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${sql.raw(role)}`.execute(
    db,
  )
  await sql`GRANT CONNECT ON DATABASE ${sql.raw('postgres')} TO ${sql.raw(role)}`.execute(
    db,
  )
  await sql`GRANT USAGE ON SCHEMA public TO ${sql.raw(role)}`.execute(db)
  await sql`GRANT SELECT ON mailbox_auth TO ${sql.raw(role)}`.execute(db)

  console.log(`role ${role} ready with SELECT on mailbox_auth only`)
}

const verify = async () => {
  const authRows = await db
    .selectFrom('mailbox_auth')
    .select(({ fn }) => [fn.countAll<string>().as('count')])
    .executeTakeFirst()

  const inboxRows = await db
    .selectFrom('inbox')
    .select(({ fn }) => [fn.countAll<string>().as('count')])
    .executeTakeFirst()

  const missing = await sql<{ email: string }>`
    SELECT i.email FROM inbox i
    LEFT JOIN mailbox_auth m ON m.email = LOWER(i.email)
    WHERE m.email IS NULL
    LIMIT 10
  `.execute(db)

  console.log(
    `verify: mailbox_auth=${authRows?.count ?? 0} inbox=${inboxRows?.count ?? 0} missing=${missing.rows.length}${
      missing.rows.length === 10 ? '+' : ''
    }`,
  )
  for (const row of missing.rows) console.log(`  missing: ${row.email}`)
}

async function main() {
  const args = process.argv.slice(2)
  const has = (flag: string) => args.includes(flag)
  const runAll =
    !has('--create-table') &&
    !has('--backfill') &&
    !has('--create-role') &&
    !has('--verify')

  if (runAll || has('--create-table')) await createTable()
  if (runAll || has('--backfill')) await backfill()

  if (has('--create-role')) {
    const index = args.indexOf('--role-password')
    const password = index >= 0 ? args[index + 1] : undefined
    if (!password)
      throw new Error('--create-role requires --role-password <pw>')
    await createRole(password)
  }

  if (runAll || has('--verify')) await verify()
}

void main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
