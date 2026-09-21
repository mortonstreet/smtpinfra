import { describe, it, expect } from 'vitest'
import {
  allControls,
  diffConfigs,
  parseDoveconf,
  parseOpendkimConf,
  parsePostconf,
  scoreConfig,
  type HostConfig,
} from '@/services/mail-config-scorer.service'
import { allDirectives } from '@/services/mail-stack-config'

/**
 * A host built the way the platform intends: every directive the shared
 * builder emits, at the value it emits.
 */
function compliantPostconf(): string {
  const lines = allDirectives('bud.smtpinfra.com').map(
    (d) => `${d.key} = ${d.value}`,
  )
  lines.push(
    'smtpd_recipient_restrictions = permit_sasl_authenticated,reject_unauth_destination',
  )
  lines.push('postscreen_dnsbl_sites = zen.spamhaus.org*3')
  return lines.join('\n')
}

/**
 * A cloud-init-built host, as the twelve migration targets actually were:
 * delivery and auth set, and none of the pacing, hygiene or TLS directives.
 */
function cloudInitPostconf(): string {
  return allDirectives('mail-3.smtpinfra.com')
    .filter(
      (d) =>
        d.key.startsWith('virtual_') ||
        d.key.startsWith('smtpd_sasl') ||
        d.key.includes('milter') ||
        d.key === 'myhostname' ||
        d.key === 'smtpd_recipient_restrictions',
    )
    .map((d) => `${d.key} = ${d.value}`)
    .join('\n')
}

const COMPLIANT: HostConfig = {
  postfix: parsePostconf(compliantPostconf()),
  opendkim: parseOpendkimConf(
    'Canonicalization relaxed/relaxed\nOversignHeaders From\nSubDomains yes',
  ),
  dovecot: parseDoveconf(
    'ssl = required\ndisable_plaintext_auth = yes\nssl_min_protocol = TLSv1.2',
  ),
}

const CLOUD_INIT: HostConfig = {
  postfix: parsePostconf(cloudInitPostconf()),
  // The packaged default, which is what every cloud-init host actually had.
  opendkim: parseOpendkimConf('Canonicalization relaxed/simple'),
  dovecot: parseDoveconf('ssl = required\ndisable_plaintext_auth = yes'),
}

// ===========================================================================
// Parsers
// ===========================================================================

describe('parsePostconf', () => {
  it('reads key = value', () => {
    const map = parsePostconf(
      'myhostname = mail.example.com\nmyorigin = $mydomain',
    )
    expect(map.get('myhostname')).toBe('mail.example.com')
    expect(map.get('myorigin')).toBe('$mydomain')
  })

  it('joins continuation lines', () => {
    // Postfix wraps long values onto indented lines. Treating those as new
    // entries truncates exactly the settings most worth checking — restriction
    // lists are the longest values in the file.
    const map = parsePostconf(
      'smtpd_recipient_restrictions = permit_sasl_authenticated,\n    reject_unauth_destination,\n    reject_invalid_helo_hostname',
    )
    expect(map.get('smtpd_recipient_restrictions')).toBe(
      'permit_sasl_authenticated, reject_unauth_destination, reject_invalid_helo_hostname',
    )
  })

  it('keeps a value containing an equals sign intact', () => {
    const map = parsePostconf('foo = a=b')
    expect(map.get('foo')).toBe('a=b')
  })

  it('ignores comments and blank lines', () => {
    expect(parsePostconf('# a comment\n\nfoo = bar').size).toBe(1)
  })

  it('records an empty value rather than dropping the key', () => {
    // An explicitly empty setting is different from an absent one.
    const map = parsePostconf('smtp_destination_rate_delay =')
    expect(map.has('smtp_destination_rate_delay')).toBe(true)
    expect(map.get('smtp_destination_rate_delay')).toBe('')
  })
})

describe('parseDoveconf', () => {
  it('qualifies nested keys by their block', () => {
    // The same leaf key means different things in different blocks, so a bare
    // lookup would answer the wrong question.
    const map = parseDoveconf(
      'ssl = required\nservice imap-login {\n  inet_listener imap {\n    port = 143\n  }\n}',
    )
    expect(map.get('service/imap-login/inet_listener/imap/port')).toBe('143')
    expect(map.get('ssl')).toBe('required')
  })

  it('does not let a nested key shadow a top-level one', () => {
    const map = parseDoveconf('ssl = required\nservice x {\n  ssl = no\n}')
    expect(map.get('ssl')).toBe('required')
    expect(map.get('service/x/ssl')).toBe('no')
  })
})

describe('parseOpendkimConf', () => {
  it('reads whitespace-separated directives', () => {
    const map = parseOpendkimConf('Canonicalization relaxed/relaxed\nMode sv')
    expect(map.get('Canonicalization')).toBe('relaxed/relaxed')
    expect(map.get('Mode')).toBe('sv')
  })

  it('ignores comments', () => {
    expect(parseOpendkimConf('# Socket inet:8891\nMode sv').has('Socket')).toBe(
      false,
    )
  })
})

// ===========================================================================
// Scoring
// ===========================================================================

describe('scoreConfig', () => {
  it('grades a compliant host an A', () => {
    const result = scoreConfig(COMPLIANT)
    expect(result.failures.map((f) => f.id)).toEqual([])
    expect(result.grade).toBe('A')
    expect(result.coverage).toBe(1)
  })

  it('detects the divergence that went unnoticed for months', () => {
    // The plan's acceptance test: run the scorer against a cloud-init-built
    // host and confirm it reports the settings measured as missing.
    const result = scoreConfig(CLOUD_INIT)
    const failed = result.failures.map((f) => f.id)

    expect(failed).toContain('postfix.smtp_destination_rate_delay')
    expect(failed).toContain('postfix.disable_vrfy_command')
    expect(failed).toContain('postfix.smtpd_helo_required')
    expect(failed).toContain('opendkim.canonicalization')
    expect(failed).toContain('opendkim.oversign_from')
  })

  it('caps the grade at D on a single critical failure', () => {
    // "DKIM is misconfigured but 40 other settings are right" is not a B. The
    // whole reason this harness exists is that a host can look healthy on
    // every outside measure while signing mail nobody can verify.
    const nearlyPerfect: HostConfig = {
      ...COMPLIANT,
      opendkim: parseOpendkimConf(
        'Canonicalization relaxed/simple\nOversignHeaders From',
      ),
    }
    const result = scoreConfig(nearlyPerfect)
    expect(result.score).toBeGreaterThan(90)
    expect(result.grade).toBe('D')
    expect(result.cappedBy).toBe('opendkim.canonicalization')
  })

  it('does not cap on a high-severity failure alone', () => {
    const result = scoreConfig({
      ...COMPLIANT,
      opendkim: parseOpendkimConf('Canonicalization relaxed/relaxed'),
    })
    expect(result.cappedBy).toBeUndefined()
    expect(result.grade).not.toBe('D')
  })

  it('treats an unreadable source as unknown, not as a pass', () => {
    // A host we could not read is not a compliant host — and it is not a
    // broken one either.
    const partial = scoreConfig({ postfix: COMPLIANT.postfix })
    expect(partial.unknown).toBeGreaterThan(0)
    expect(partial.coverage).toBeLessThan(1)
    expect(
      partial.results
        .filter((r) => r.source === 'opendkim')
        .every((r) => r.status === 'unknown'),
    ).toBe(true)
  })

  it('excludes unknowns from the denominator rather than failing them', () => {
    const full = scoreConfig(COMPLIANT)
    const postfixOnly = scoreConfig({ postfix: COMPLIANT.postfix })
    // Both are fully compliant in what could be read, so both score 100 —
    // they differ in coverage, not in score.
    expect(full.score).toBe(100)
    expect(postfixOnly.score).toBe(100)
    expect(postfixOnly.coverage).toBeLessThan(full.coverage)
  })

  it('scores an entirely unreadable host as F with zero coverage', () => {
    const nothing = scoreConfig({})
    expect(nothing.coverage).toBe(0)
    expect(nothing.grade).toBe('F')
    expect(nothing.score).toBe(0)
  })

  it('orders failures by severity', () => {
    const result = scoreConfig(CLOUD_INIT)
    const severities = result.failures.map((f) => f.severity)
    const rank = { critical: 0, high: 1, medium: 2, low: 3 }
    for (let i = 1; i < severities.length; i += 1) {
      expect(rank[severities[i]]).toBeGreaterThanOrEqual(
        rank[severities[i - 1]],
      )
    }
  })

  it('gives every failure an actionable remedy', () => {
    for (const failure of scoreConfig(CLOUD_INIT).failures) {
      expect(failure.remedy.length).toBeGreaterThan(5)
      expect(failure.why.length).toBeGreaterThan(10)
    }
  })

  it('reports per-category scores', () => {
    const result = scoreConfig(CLOUD_INIT)
    const pacing = result.byCategory.find((c) => c.category === 'pacing')
    expect(pacing?.failed).toBeGreaterThan(0)
    const storage = result.byCategory.find((c) => c.category === 'storage')
    expect(storage?.score).toBe(100)
  })
})

describe('list-valued directives', () => {
  it('accepts a host running extra milters alongside OpenDKIM', () => {
    // Measured on the live estate: every host runs Rspamd beside OpenDKIM, so
    // `smtpd_milters` is a three-entry list. Graded by equality that was a
    // *critical* failure and capped all fourteen servers at D — punishing them
    // for having more spam filtering than the baseline specifies. A control
    // that penalises a better-configured host is worse than no control.
    const result = scoreConfig({
      postfix: parsePostconf(
        'smtpd_milters = inet:127.0.0.1:11332,inet:127.0.0.1:8891,inet:127.0.0.1:8893',
      ),
    })
    const milter = result.results.find((r) => r.id === 'postfix.smtpd_milters')
    expect(milter?.status).toBe('pass')
  })

  it('still fails when the required milter is absent', () => {
    const result = scoreConfig({
      postfix: parsePostconf('smtpd_milters = inet:127.0.0.1:11332'),
    })
    expect(
      result.results.find((r) => r.id === 'postfix.smtpd_milters')?.status,
    ).toBe('fail')
  })

  it('accepts a longer restriction list that contains the required terms', () => {
    const result = scoreConfig({
      postfix: parsePostconf(
        'smtpd_recipient_restrictions = permit_mynetworks,permit_sasl_authenticated,reject_unauth_destination,reject_invalid_helo_hostname',
      ),
    })
    expect(
      result.results.find(
        (r) => r.id === 'postfix.smtpd_recipient_restrictions',
      )?.status,
    ).toBe('pass')
  })
})

describe('specific controls', () => {
  it('flags a bare hostname, which large receivers reject outright', () => {
    const result = scoreConfig({ postfix: parsePostconf('myhostname = mail') })
    expect(
      result.failures.find((f) => f.id === 'postfix.myhostname_fqdn'),
    ).toBeDefined()
  })

  it('flags an open relay as critical', () => {
    const result = scoreConfig({
      postfix: parsePostconf('smtpd_recipient_restrictions = permit'),
    })
    const relay = result.failures.find((f) => f.id === 'postfix.no_open_relay')
    expect(relay?.severity).toBe('critical')
  })

  it('accepts Dovecot leaving disable_plaintext_auth unset, since its default is safe', () => {
    // Unlike most controls, where unset means the bootstrap never ran.
    const result = scoreConfig({ dovecot: parseDoveconf('ssl = required') })
    expect(
      result.results.find((r) => r.id === 'dovecot.no_plaintext_auth')?.status,
    ).toBe('pass')
  })

  it('flags a Dovecot TLS floor below 1.2', () => {
    const result = scoreConfig({
      dovecot: parseDoveconf('ssl_min_protocol = TLSv1'),
    })
    expect(
      result.failures.find((f) => f.id === 'dovecot.ssl_min_protocol'),
    ).toBeDefined()
  })
})

describe('controls are generated, not restated', () => {
  it('grades every directive the shared builder emits', () => {
    // Restating the directive list here is exactly how the two builders
    // diverged in the first place; there is no reason to reintroduce the same
    // hazard one layer up.
    const ids = new Set(allControls().map((c) => c.id))
    for (const directive of allDirectives('x.example.com')) {
      if (directive.key === 'myhostname') continue
      expect(
        ids.has(`postfix.${directive.key}`),
        `${directive.key} is ungraded`,
      ).toBe(true)
    }
  })

  it('has no duplicate control ids', () => {
    const ids = allControls().map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('diffConfigs', () => {
  it('reports exactly what differs between two hosts', () => {
    const diff = diffConfigs(COMPLIANT, CLOUD_INIT)
    const ids = diff.map((d) => d.id)
    expect(ids).toContain('postfix.smtp_destination_rate_delay')
    expect(ids).toContain('opendkim.canonicalization')

    const dkim = diff.find((d) => d.id === 'opendkim.canonicalization')
    expect(dkim?.left).toBe('relaxed/relaxed')
    expect(dkim?.right).toBe('relaxed/simple')
  })

  it('is empty for two identical hosts', () => {
    expect(diffConfigs(COMPLIANT, COMPLIANT)).toEqual([])
  })
})
