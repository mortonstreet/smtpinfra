/**
 * Production wiring for `mail-config-scorer.service.ts`.
 *
 * Reads the three configuration sources off a live host over SSH. The scorer
 * itself never touches a socket.
 */

import { execSsh, type SshTarget } from '@/integrations/ssh.integration'
import logger from '@/lib/logger'
import {
  parseDoveconf,
  parseOpendkimConf,
  parsePostconf,
  type HostConfig,
} from './mail-config-scorer.service'

/**
 * Fetch the effective configuration of a host.
 *
 * Each source is read independently and a failure yields `undefined` rather
 * than aborting. A host with no Dovecot is still worth grading on its Postfix,
 * and the scorer reports the gap as `unknown` coverage rather than silently
 * treating the missing controls as passes.
 *
 * `postconf -n` rather than reading `main.cf`: it reports the *effective*
 * configuration including defaults and anything set elsewhere, which is what a
 * receiver actually experiences. Parsing `main.cf` would grade our intent
 * instead of the host's behaviour, and the two diverged on every cloud-init
 * host in this estate.
 */
export async function fetchHostConfig(
  target: SshTarget,
): Promise<HostConfig> {
  const read = async (
    label: string,
    command: string,
  ): Promise<string | undefined> => {
    try {
      const result = await execSsh(target, command)
      if (result.code !== 0 || !result.stdout.trim()) return undefined
      return result.stdout
    } catch (error) {
      logger.warn(
        {
          host: target.host,
          label,
          err: error instanceof Error ? error.message : String(error),
        },
        'Could not read mail configuration source',
      )
      return undefined
    }
  }

  const [postfix, dovecot, opendkim] = await Promise.all([
    read('postfix', 'postconf -n 2>/dev/null'),
    read('dovecot', 'doveconf -n 2>/dev/null'),
    read('opendkim', 'cat /etc/opendkim.conf 2>/dev/null'),
  ])

  return {
    postfix: postfix ? parsePostconf(postfix) : undefined,
    dovecot: dovecot ? parseDoveconf(dovecot) : undefined,
    opendkim: opendkim ? parseOpendkimConf(opendkim) : undefined,
  }
}
