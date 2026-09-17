/**
 * Re-extract and republish DKIM public keys.
 *
 * `extractDkimPublicKey` used to strip the quotes from opendkim-genkey's
 * BIND-format output and collapse whitespace, which left a space where the
 * 255-byte character-string boundary had been. The `p=` regex stopped there,
 * so every 2048-bit key was stored and published truncated to ~250 characters.
 *
 * A truncated key is worse than a missing one: the MTA still signs, no
 * receiver can verify the signature, and the message reads as spoofed.
 * Measured 2026-09-16: 90 of 90 live domains were affected.
 *
 * This reads each domain's key file off the mail server with the fixed parser,
 * updates `domain.dnsRecords`, and republishes the TXT record with correct
 * 255-byte chunking.
 *
 * Usage:
 *   pnpm --filter backend cli:repair-dkim              # report only
 *   pnpm --filter backend cli:repair-dkim -- --apply   # fix DNS + database
 */
import { createPublicKey } from 'node:crypto'
import dns from 'dns/promises'
import { db } from '@/lib/db'
import { execSsh } from '@/integrations/ssh.integration'
import { dkimRecord } from '@/integrations/powerdns.integration'
import * as powerdns from '@/integrations/powerdns.integration'
import logger from '@/lib/logger'

const apply = process.argv.includes('--apply')
const only = process.argv.find((a) => a.startsWith('--domain='))?.split('=')[1]

const parses = (key: string): boolean => {
  try {
    createPublicKey({
      key: `-----BEGIN PUBLIC KEY-----\n${key.replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----\n`,
      format: 'pem',
      type: 'spki',
    })
    return true
  } catch {
    return false
  }
}

/** Same logic as the fixed extractor in dns-provision.service.ts. */
const extractKey = (txtFile: string): string | null => {
  const withoutComment = txtFile.replace(/;[^"\n]*$/gm, '')
  const chunks = withoutComment.match(/"((?:[^"\\]|\\.)*)"/g)
  const assembled = chunks
    ? chunks.map((c) => c.slice(1, -1)).join('')
    : withoutComment.replace(/[()]/g, '')
  const key = assembled.match(/p=([A-Za-z0-9+/=]+)/)?.[1]
  return key && parses(key) ? key : null
}

const publishedKey = async (
  domain: string,
  selector: string,
): Promise<string | null> => {
  try {
    const records = (
      await dns.resolveTxt(`${selector}._domainkey.${domain}`)
    ).map((p) => p.join(''))
    const rec = records.find((r) => /v=DKIM1/i.test(r)) ?? ''
    return rec.match(/p=([A-Za-z0-9+/=]+)/)?.[1] ?? null
  } catch {
    return null
  }
}

const run = async () => {
  const domains = await db
    .selectFrom('domain')
    .innerJoin('server', 'server.id', 'domain.serverId')
    .select([
      'domain.id as id',
      'domain.name as name',
      'domain.dnsRecords as dnsRecords',
      'server.hostname as serverHostname',
      'server.ipAddress as serverIp',
    ])
    .$if(!!only, (qb) => qb.where('domain.name', '=', only!))
    .execute()

  console.log(
    `${apply ? 'APPLYING' : 'DRY RUN'} - checking DKIM on ${domains.length} domains\n`,
  )

  let healthy = 0
  let repaired = 0
  let failed = 0

  for (const domain of domains) {
    const selector = ((
      domain.dnsRecords as Record<string, { selector?: string }> | null
    )?.dkim?.selector ?? 'default') as string

    const live = await publishedKey(domain.name, selector)
    if (live && parses(live)) {
      healthy++
      continue
    }

    const path = `/etc/opendkim/keys/${domain.name}/${selector}.txt`
    const result = await execSsh(
      { host: domain.serverIp, username: 'provision' },
      `sudo cat ${path}`,
    ).catch((error) => {
      logger.error({ error, domain: domain.name }, 'Failed to read key file')
      return null
    })

    const correct = result?.stdout ? extractKey(result.stdout) : null
    if (!correct) {
      failed++
      console.log(
        `  FAIL     ${domain.name} - could not read a usable key from ${path}`,
      )
      continue
    }

    console.log(
      `  REPAIR   ${domain.name} - published ${live?.length ?? 0} chars, real key is ${correct.length}`,
    )

    if (!apply) {
      repaired++
      continue
    }

    try {
      const target = { host: domain.serverIp, username: 'provision' }
      const apiKey = await powerdns.getApiKey(target)
      await powerdns.patchRecords(target, apiKey, domain.name, [
        dkimRecord(domain.name, correct, selector),
      ])

      const records = (domain.dnsRecords ?? {}) as Record<string, unknown>
      await db
        .updateTable('domain')
        .set({
          dnsRecords: {
            ...records,
            dkim: {
              ...((records.dkim as Record<string, unknown>) ?? {}),
              selector,
              host: `${selector}._domainkey`,
              publicKey: correct,
            },
          },
          updatedAt: new Date(),
        })
        .where('id', '=', domain.id)
        .execute()

      repaired++
    } catch (error) {
      failed++
      logger.error({ error, domain: domain.name }, 'Failed to republish DKIM')
    }
  }

  console.log('\nalready healthy :', healthy)
  console.log(apply ? 'repaired        :' : 'would repair    :', repaired)
  console.log('failed          :', failed)
  if (!apply && repaired > 0) {
    console.log('\nDry run - nothing written. Re-run with --apply.')
  }
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
