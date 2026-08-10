import 'dotenv/config'
import { db } from '@/lib/db'
import { completeInboxProvisioning } from '@/services/server.service'

/**
 * Re-provision mailboxes that exist in the database but not on the mail server.
 *
 * Inboxes created with supplied SMTP credentials had their server-side
 * provisioning run fire-and-forget, so a failed `dovecot-add-mailbox` left an
 * `active` inbox row backed by no real mailbox. Those inboxes authenticate with
 * 535 and can never send.
 *
 * `dovecot-add-mailbox` mints its own password, so repairing rotates the stored
 * credentials — safe here precisely because the current ones do not work.
 *
 * Usage:
 *   pnpm --filter backend cli:repair-missing-mailboxes -- --emails a@x.com,b@y.com
 *   pnpm --filter backend cli:repair-missing-mailboxes -- --file ./missing.json
 *   pnpm --filter backend cli:repair-missing-mailboxes -- --file ./missing.json --dry-run
 */
function parseArgs() {
  const args = process.argv.slice(2)
  const get = (flag: string) => {
    const index = args.indexOf(flag)
    return index >= 0 ? args[index + 1] : undefined
  }

  return {
    emails: get('--emails')
      ?.split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    file: get('--file'),
    dryRun: args.includes('--dry-run'),
  }
}

async function main() {
  const { emails, file, dryRun } = parseArgs()

  let targets = emails ?? []
  if (file) {
    const contents = await import('node:fs/promises').then((fs) =>
      fs.readFile(file, 'utf8'),
    )
    targets = [...targets, ...(JSON.parse(contents) as string[])]
  }

  targets = [...new Set(targets)]
  if (targets.length === 0) {
    throw new Error('No target emails supplied. Pass --emails or --file.')
  }

  const inboxes = await db
    .selectFrom('inbox')
    .select(['id', 'email', 'organizationId', 'serverId'])
    .where('email', 'in', targets)
    .execute()

  const found = new Set(inboxes.map((inbox) => inbox.email))
  const unknown = targets.filter((email) => !found.has(email))
  if (unknown.length > 0) {
    console.warn(`Skipping ${unknown.length} email(s) with no inbox row`)
  }

  console.log(
    `${dryRun ? '[dry run] ' : ''}Repairing ${inboxes.length} mailbox(es)`,
  )

  const failures: Array<{ email: string; error: string }> = []
  let repaired = 0
  let attempted = 0

  /**
   * Dropped pooler connections and SSH resets are routine over a run this long
   * and are not the mailbox's fault — retry them rather than burning the
   * inbox. An unretried drop is what previously aborted a run at 240/348.
   */
  const isTransient = (message: string) =>
    /econnreset|etimedout|econnrefused|epipe|socket hang up|handshake|connection terminated|connection closed|server closed the connection/i.test(
      message,
    )

  const provisionWithRetry = async (inbox: (typeof inboxes)[number]) => {
    let lastError = 'unknown error'

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        // Omitting smtpCredentials makes the freshly provisioned password
        // authoritative, so the database ends up matching the server.
        const result = await completeInboxProvisioning(inbox.id, {
          organizationId: inbox.organizationId,
          serverId: inbox.serverId,
          email: inbox.email,
        })

        if (result.success) return { ok: true as const }
        lastError = result.error ?? 'unknown error'
        if (!isTransient(lastError))
          return { ok: false as const, error: lastError }
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'unknown error'
        if (!isTransient(lastError))
          return { ok: false as const, error: lastError }
      }

      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
      }
    }

    return { ok: false as const, error: `${lastError} (after 3 attempts)` }
  }

  for (const [index, inbox] of inboxes.entries()) {
    const position = `${index + 1}/${inboxes.length}`

    if (dryRun) {
      console.log(`${position} would repair ${inbox.email}`)
      continue
    }

    attempted++
    const result = await provisionWithRetry(inbox)

    if (result.ok) {
      repaired++
      console.log(`${position} OK   ${inbox.email}`)
    } else {
      failures.push({ email: inbox.email, error: result.error })
      console.log(`${position} FAIL ${inbox.email} — ${result.error}`)
    }
  }

  // A run that stops early must never look like success. Anything neither
  // repaired nor explicitly failed was never tried, and saying so is the
  // difference between "done" and "silently 30% short".
  const unattempted = dryRun ? 0 : inboxes.length - attempted

  console.log(
    `\nRepaired ${repaired}, failed ${failures.length}, unattempted ${unattempted}, of ${inboxes.length} targeted`,
  )
  if (failures.length > 0) {
    console.log(
      failures
        .slice(0, 20)
        .map((failure) => `  ${failure.email}: ${failure.error}`)
        .join('\n'),
    )
  }

  if (
    !dryRun &&
    (failures.length > 0 || unattempted > 0 || unknown.length > 0)
  ) {
    process.exitCode = 1
  }
}

void main()
  .then(() => {
    process.exit(process.exitCode ?? 0)
  })
  .catch((error) => {
    // An unhandled throw means the run stopped early with work outstanding.
    console.error('Run aborted before completion:', error)
    process.exit(1)
  })
