import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  allDirectives,
  cloudInitRuncmd,
  expectedDirectiveKeys,
  mailStackCommands,
  postconfCommand,
  shellScript,
  HYGIENE_DIRECTIVES,
  PACING_DIRECTIVES,
  TLS_DIRECTIVES,
  OPENDKIM_COMMANDS,
} from '@/services/mail-stack-config'

const FQDN = 'mail-3.smtpinfra.com'

/**
 * The six directives that were in the SSH bootstrap and *not* in cloud-init.
 *
 * Every one of the twelve migration targets was built by cloud-init, so every
 * one of them had no outbound pacing and signed DKIM with OpenDKIM's default
 * `relaxed/simple` — whose `simple` body half breaks on any whitespace change
 * in transit. Resuming the rotation against those hosts would have shipped
 * broken signing to the whole estate.
 */
const PREVIOUSLY_DIVERGENT = [
  'smtp_destination_rate_delay',
  'disable_vrfy_command',
  'smtpd_helo_required',
  'Canonicalization',
  'OversignHeaders',
]

describe('the two bootstrap paths agree', () => {
  it('emits an identical command list to both', () => {
    // The invariant the collapse exists to hold. Two builders drifting is not
    // a bug to fix once; it recurs every time somebody hardens one path.
    const cloud = cloudInitRuncmd(FQDN)
      .split('\n')
      .map((line) => line.replace(/^ {2}- /, ''))
    const ssh = shellScript(FQDN).split('\n')
    expect(cloud).toEqual(ssh)
  })

  it('carries every directive that used to be missing from cloud-init', () => {
    const cloud = cloudInitRuncmd(FQDN)
    const ssh = shellScript(FQDN)
    for (const directive of PREVIOUSLY_DIVERGENT) {
      expect(cloud, `cloud-init is missing ${directive}`).toContain(directive)
      expect(ssh, `ssh is missing ${directive}`).toContain(directive)
    }
  })

  it('sets DKIM canonicalization to relaxed/relaxed on both paths', () => {
    // `relaxed/simple` is the packaged default and the reason signatures broke
    // in transit. The body half is the part that matters.
    for (const output of [cloudInitRuncmd(FQDN), shellScript(FQDN)]) {
      expect(output).toContain('Canonicalization relaxed/relaxed')
      expect(output).not.toContain('relaxed/simple')
    }
  })
})

describe('no builder may define its own directives', () => {
  /**
   * The regression guard that actually prevents recurrence.
   *
   * Asserting the two current outputs match only proves today's state. This
   * asserts that neither builder can quietly grow a directive of its own
   * again, which is how they diverged in the first place.
   */
  const builders = [
    'src/services/infrastructure.service.ts',
    'src/services/server.service.ts',
  ]

  it('keeps every postconf invocation in the shared module', () => {
    for (const file of builders) {
      const source = readFileSync(join(process.cwd(), file), 'utf8')
      // Comments describing the history are fine; executable invocations are
      // not.
      const offending = source
        .split('\n')
        .filter((line) => /postconf\s+-[eMP]\b/.test(line))
        .filter((line) => !line.trim().startsWith('*'))
        .filter((line) => !line.trim().startsWith('//'))
        .filter((line) => !line.trim().startsWith('#'))
      expect(offending, `${file} defines its own postconf commands`).toEqual([])
    }
  })

  it('keeps every opendkim.conf edit in the shared module', () => {
    for (const file of builders) {
      const source = readFileSync(join(process.cwd(), file), 'utf8')
      const offending = source
        .split('\n')
        .filter((line) => /sed -i .*opendkim\.conf/.test(line))
        .filter((line) => !line.trim().startsWith('*'))
      expect(offending, `${file} edits opendkim.conf directly`).toEqual([])
    }
  })
})

describe('directive rendering', () => {
  it('single-quotes a value containing Postfix variable syntax', () => {
    // `$myhostname` is Postfix's own syntax, resolved by Postfix at runtime.
    // In double quotes bash expands it, finds nothing, and under `set -u`
    // aborts — after which every line below silently never ran. That is
    // precisely how SSH-bootstrapped hosts lost their DKIM canonicalization
    // while the step still reported success.
    const banner = HYGIENE_DIRECTIVES.find((d) => d.key === 'smtpd_banner')!
    expect(banner.literal).toBe(true)
    expect(postconfCommand(banner)).toBe(
      "postconf -e 'smtpd_banner = $myhostname ESMTP'",
    )
  })

  it('double-quotes an ordinary value', () => {
    expect(postconfCommand({ key: 'a', value: 'b' })).toBe(
      'postconf -e "a = b"',
    )
  })

  it('never emits a double-quoted value containing a dollar sign', () => {
    // The `set -u` abort, as a rule rather than a single case.
    for (const command of mailStackCommands(FQDN)) {
      if (command.startsWith('postconf -e "')) {
        expect(command, `${command} would be expanded by bash`).not.toMatch(
          /\$/,
        )
      }
    }
  })

  it('uses the host it was given', () => {
    expect(shellScript(FQDN)).toContain(`postconf -e "myhostname = ${FQDN}"`)
  })
})

describe('hardening added while collapsing the builders', () => {
  it('sets a TLS protocol floor above TLS 1.1', () => {
    // Opportunistic TLS with no floor negotiates SSLv3 or TLS 1.0 with any
    // receiver offering nothing better, and TLS-RPT reports those as failures.
    const script = shellScript(FQDN)
    for (const key of [
      'smtpd_tls_mandatory_protocols',
      'smtp_tls_mandatory_protocols',
    ]) {
      expect(script).toContain(key)
    }
    expect(script).toContain('!SSLv2,!SSLv3,!TLSv1,!TLSv1.1')
  })

  it('keeps outbound TLS opportunistic, not mandatory', () => {
    // Mandatory TLS to every destination means silently not delivering to the
    // ones that cannot do it — trading a reputation problem for a delivery
    // problem.
    const level = TLS_DIRECTIVES.find(
      (d) => d.key === 'smtp_tls_security_level',
    )
    expect(level?.value).toBe('may')
  })

  it('raises the message size limit to match what Gmail accepts', () => {
    const limit = HYGIENE_DIRECTIVES.find((d) => d.key === 'message_size_limit')
    expect(Number(limit?.value)).toBe(26214400)
  })

  it('paces outbound mail, which cloud-init never did', () => {
    const delay = PACING_DIRECTIVES.find(
      (d) => d.key === 'smtp_destination_rate_delay',
    )
    expect(delay?.value).toBe('2s')
  })
})

describe('the directive set', () => {
  it('has no duplicate keys', () => {
    // A duplicate means the last one silently wins, which is how a
    // hardening change gets undone by a merge.
    const keys = allDirectives(FQDN).map((d) => d.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('exposes its keys for the config scorer to grade a live host against', () => {
    // One source of truth, three consumers: cloud-init, SSH, and the scorer.
    const keys = expectedDirectiveKeys()
    expect(keys).toContain('smtp_destination_rate_delay')
    expect(keys).toContain('smtpd_tls_mandatory_protocols')
    expect(keys.length).toBeGreaterThan(20)
  })

  it('writes OpenDKIM settings idempotently', () => {
    // Both bootstrap paths may run over the same host, so a second run must
    // not append a duplicate stanza.
    for (const command of OPENDKIM_COMMANDS) {
      expect(command).toMatch(/grep -q/)
    }
  })
})
