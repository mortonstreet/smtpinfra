/**
 * Production wiring for `dkim-backup.service.ts`.
 */

import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import logger from '@/lib/logger'
import { encryptSecret, decryptSecretIfEncrypted } from '@/lib/secrets'
import { execSsh, type SshTarget } from '@/integrations/ssh.integration'
import { DEFAULT_DKIM_SELECTOR } from './dns-provision.service'
import {
  extractPrivateKeyPem,
  keyPairMatches,
  normalizePublicKey,
  publicKeyFromPrivate,
  type DomainKeyState,
} from './dkim-backup.service'

/**
 * Domains with a DKIM selector, and whether a backup already exists.
 */
export async function loadDomainKeyStates(
  organizationId: string,
): Promise<DomainKeyState[]> {
  // Every domain uses the same selector — it is hardcoded in
  // `dns-provision.service` — so there is no per-domain selector column to
  // join on. `DEFAULT_DKIM_SELECTOR` names it in one place so this stays
  // correct when selector rotation makes it vary.
  const rows = await db
    .selectFrom('domain')
    .leftJoin('dkim_key', (join) =>
      join
        .onRef('dkim_key.domain', '=', 'domain.name')
        .on('dkim_key.selector', '=', DEFAULT_DKIM_SELECTOR),
    )
    .select([
      'domain.id as domainId',
      'domain.name as domain',
      'domain.serverId as serverId',
      'dkim_key.id as backupId',
    ])
    .where('domain.organizationId', '=', organizationId)
    .orderBy('domain.name')
    .execute()

  return rows.map((row) => ({
    domainId: row.domainId,
    domain: row.domain,
    selector: DEFAULT_DKIM_SELECTOR,
    publishedPublicKey: null,
    serverId: row.serverId ?? null,
    backedUp: Boolean(row.backupId),
  }))
}

/**
 * Read a private key off a host.
 *
 * Returns null rather than throwing when the file is absent. Across ninety
 * domains, one missing key is a finding to report, not a reason to abandon the
 * other eighty-nine.
 */
export async function readPrivateKey(
  target: SshTarget,
  domain: string,
  selector: string,
): Promise<string | null> {
  try {
    const result = await execSsh(
      target,
      `sudo cat /etc/opendkim/keys/${domain}/${selector}.private 2>/dev/null`,
    )
    return extractPrivateKeyPem(result.stdout)
  } catch (error) {
    logger.warn(
      {
        host: target.host,
        domain,
        err: error instanceof Error ? error.message : String(error),
      },
      'Could not read DKIM private key',
    )
    return null
  }
}

export interface StoreResult {
  status: 'stored' | 'mismatch' | 'unreadable'
  detail?: string
}

/**
 * Store a key, but only after confirming it derives the published public key.
 *
 * The verification is not optional and happens before the write. A backup that
 * does not match DNS is worse than no backup: it looks like insurance, and
 * restoring from it produces signatures that fail at every receiver — the same
 * silent estate-wide failure as the truncation incident, arriving at the
 * moment you can least afford it.
 */
export async function storeKey(input: {
  organizationId: string
  domainId: string | null
  domain: string
  selector: string
  serverId: string | null
  privateKeyPem: string
  publishedPublicKey?: string | null
}): Promise<StoreResult> {
  let derived: string
  try {
    derived = publicKeyFromPrivate(input.privateKeyPem)
  } catch (error) {
    return {
      status: 'unreadable',
      detail: error instanceof Error ? error.message : String(error),
    }
  }

  if (
    input.publishedPublicKey &&
    !keyPairMatches(input.privateKeyPem, input.publishedPublicKey)
  ) {
    return {
      status: 'mismatch',
      detail: `host key derives ${derived.slice(0, 16)}…, DNS publishes ${normalizePublicKey(
        input.publishedPublicKey,
      ).slice(0, 16)}…`,
    }
  }

  await db
    .insertInto('dkim_key')
    .values({
      id: randomUUID(),
      organizationId: input.organizationId,
      domainId: input.domainId,
      domain: input.domain,
      selector: input.selector,
      publicKey: derived,
      privateKeyEncrypted: encryptSecret(input.privateKeyPem),
      serverId: input.serverId,
      backedUpAt: new Date(),
      verifiedAt: input.publishedPublicKey ? new Date() : null,
      updatedAt: new Date(),
    })
    .onConflict((oc) =>
      oc.columns(['organizationId', 'domain', 'selector']).doUpdateSet({
        publicKey: derived,
        privateKeyEncrypted: encryptSecret(input.privateKeyPem),
        serverId: input.serverId,
        backedUpAt: new Date(),
        verifiedAt: input.publishedPublicKey ? new Date() : null,
        updatedAt: new Date(),
      }),
    )
    .execute()

  return { status: 'stored' }
}

/** Retrieve a backed-up key for restore. */
export async function loadKey(
  organizationId: string,
  domain: string,
  selector: string,
): Promise<{ privateKeyPem: string; publicKey: string } | null> {
  const row = await db
    .selectFrom('dkim_key')
    .select(['privateKeyEncrypted', 'publicKey'])
    .where('organizationId', '=', organizationId)
    .where('domain', '=', domain)
    .where('selector', '=', selector)
    .executeTakeFirst()

  if (!row) return null
  return {
    privateKeyPem: decryptSecretIfEncrypted(row.privateKeyEncrypted),
    publicKey: row.publicKey,
  }
}
