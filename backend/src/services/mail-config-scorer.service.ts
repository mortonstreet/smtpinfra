/**
 * Grade a live mail server's configuration against a versioned baseline.
 *
 * Nothing in this platform inspected configuration before this.
 * `deliverability-audit.service.ts` scores DNS and sending behaviour;
 * `mail-server-preflight.service.ts` scores what a host does on the wire. Both
 * observe the outside. Neither can tell you that OpenDKIM is signing with the
 * default `relaxed/simple`, or that outbound pacing was never set — which is
 * exactly what was wrong with all twelve migration targets, undetected for
 * months while every check reported green.
 *
 * Pure: parsers in, grades out. `mail-config-scorer.deps.ts` fetches the files.
 *
 * Two deliberate choices, both taken from `reputation-model.service`:
 *
 *  - A control that could not be evaluated is `unknown`, and `unknown` is
 *    excluded from the denominator rather than counted as a pass or a fail. A
 *    host we failed to read is not a compliant host, and it is not a broken
 *    one either. `coverage` reports how much was actually checked.
 *  - The grade is not a bare percentage. A failing *critical* control caps the
 *    grade regardless of how many low-severity ones pass, because "DKIM is
 *    misconfigured but 40 other settings are right" is not a B.
 */

import { allDirectives, type PostfixDirective } from './mail-stack-config'

// ============================================
// Parsing
// ============================================

export type ConfigMap = Map<string, string>

/**
 * Parse `postconf -n` output.
 *
 * Postfix wraps long values onto continuation lines that begin with
 * whitespace. Treating those as new entries silently truncates exactly the
 * settings most worth checking — restriction lists are the longest values in
 * the file.
 */
export function parsePostconf(output: string): ConfigMap {
  const map: ConfigMap = new Map()
  let lastKey: string | null = null

  for (const rawLine of output.split('\n')) {
    if (rawLine.trim() === '' || rawLine.trimStart().startsWith('#')) continue

    if (/^\s/.test(rawLine) && lastKey) {
      map.set(lastKey, `${map.get(lastKey) ?? ''} ${rawLine.trim()}`.trim())
      continue
    }

    const eq = rawLine.indexOf('=')
    if (eq < 0) continue
    const key = rawLine.slice(0, eq).trim()
    if (!key) continue
    map.set(key, rawLine.slice(eq + 1).trim())
    lastKey = key
  }

  return map
}

/**
 * Parse `doveconf -n` output.
 *
 * Dovecot nests blocks — `service imap-login { inet_listener imap { ... } }` —
 * and the same leaf key means different things in different blocks. Keys are
 * therefore stored fully qualified (`service/imap-login/inet_listener/imap/port`)
 * as well as bare, so a control can ask for either.
 */
export function parseDoveconf(output: string): ConfigMap {
  const map: ConfigMap = new Map()
  const stack: string[] = []

  for (const rawLine of output.split('\n')) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue

    if (line.endsWith('{')) {
      stack.push(line.slice(0, -1).trim().replace(/\s+/g, '/'))
      continue
    }
    if (line === '}') {
      stack.pop()
      continue
    }

    const eq = line.indexOf('=')
    if (eq < 0) continue
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim()
    if (!key) continue

    const qualified = [...stack, key].join('/')
    map.set(qualified, value)
    // Bare key too, first writer wins so a top-level setting is not shadowed
    // by one nested inside a service block.
    if (!map.has(key)) map.set(key, value)
  }

  return map
}

/**
 * Parse `opendkim.conf`, which is whitespace-separated rather than `key = value`.
 */
export function parseOpendkimConf(output: string): ConfigMap {
  const map: ConfigMap = new Map()
  for (const rawLine of output.split('\n')) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue
    const match = line.match(/^(\S+)\s+(.*)$/)
    if (!match) continue
    map.set(match[1], match[2].trim())
  }
  return map
}

// ============================================
// Controls
// ============================================

export type Severity = 'critical' | 'high' | 'medium' | 'low'
export type Source = 'postfix' | 'dovecot' | 'opendkim'
export type Category =
  | 'authentication'
  | 'transport'
  | 'pacing'
  | 'hygiene'
  | 'abuse'
  | 'storage'

export interface HostConfig {
  postfix?: ConfigMap
  dovecot?: ConfigMap
  opendkim?: ConfigMap
}

export interface Control {
  id: string
  title: string
  source: Source
  category: Category
  severity: Severity
  /** Null when the source file was not available, so the control is unknown. */
  evaluate: (config: HostConfig) => { pass: boolean; observed: string } | null
  remedy: string
  why: string
}

const SEVERITY_WEIGHT: Record<Severity, number> = {
  critical: 10,
  high: 5,
  medium: 2,
  low: 1,
}

function get(map: ConfigMap | undefined, key: string): string | undefined {
  return map?.get(key)
}

/** A control over a single Postfix key with an exact expected value. */
function postfixExact(
  id: string,
  key: string,
  expected: string,
  options: {
    title: string
    category: Category
    severity: Severity
    why: string
    remedy?: string
  },
): Control {
  return {
    id,
    title: options.title,
    source: 'postfix',
    category: options.category,
    severity: options.severity,
    why: options.why,
    remedy: options.remedy ?? `postconf -e "${key} = ${expected}"`,
    evaluate: (config) => {
      if (!config.postfix) return null
      const observed = get(config.postfix, key)
      return {
        pass: (observed ?? '') === expected,
        observed: observed ?? '(unset)',
      }
    },
  }
}

/** A control over a Postfix key matched by predicate rather than equality. */
function postfixMatching(
  id: string,
  key: string,
  predicate: (value: string | undefined) => boolean,
  options: {
    title: string
    category: Category
    severity: Severity
    why: string
    remedy: string
  },
): Control {
  return {
    id,
    title: options.title,
    source: 'postfix',
    category: options.category,
    severity: options.severity,
    why: options.why,
    remedy: options.remedy,
    evaluate: (config) => {
      if (!config.postfix) return null
      const observed = get(config.postfix, key)
      return { pass: predicate(observed), observed: observed ?? '(unset)' }
    },
  }
}

/**
 * Directives whose value is a *list*, where the platform's value must be
 * present but need not be the whole of it.
 *
 * Exact-matching these is wrong, and was actively misleading: every host in
 * the estate runs Rspamd alongside OpenDKIM, so `smtpd_milters` reads
 * `inet:127.0.0.1:11332,inet:127.0.0.1:8891,inet:127.0.0.1:8893`. Graded by
 * equality that is a *critical* failure, which capped all fourteen servers at
 * D for having more spam filtering than the baseline specifies. A control that
 * punishes a host for being better configured than the template is worse than
 * no control at all.
 */
const LIST_VALUED = new Set([
  'smtpd_milters',
  'non_smtpd_milters',
  'smtpd_recipient_restrictions',
  'smtpd_helo_restrictions',
  'smtpd_sender_restrictions',
  'smtpd_client_restrictions',
])

/** Every element of the expected value appears in the observed one. */
function containsAllElements(observed: string, expected: string): boolean {
  const have = new Set(
    observed
      .split(/[,\s]+/)
      .map((part) => part.trim())
      .filter(Boolean),
  )
  return expected
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .every((part) => have.has(part))
}

/**
 * Controls derived from the shared builder configuration.
 *
 * Generated from `allDirectives()` rather than restated, so a directive added
 * to the builders is graded automatically. Restating them is how the builders
 * themselves diverged; there is no reason to reintroduce the same hazard one
 * layer up.
 */
function builtControls(): Control[] {
  const severityFor = (key: string): Severity => {
    if (
      key.startsWith('smtp_destination') ||
      key === 'default_destination_rate_delay'
    ) {
      return 'high'
    }
    if (key.includes('tls')) return 'high'
    if (
      key.startsWith('virtual_') ||
      key.startsWith('smtpd_sasl') ||
      key.includes('milter')
    ) {
      return 'critical'
    }
    return 'medium'
  }
  const categoryFor = (key: string): Category => {
    if (key.includes('tls')) return 'transport'
    if (key.includes('destination') || key.includes('queue_lifetime'))
      return 'pacing'
    if (key.includes('sasl') || key.includes('milter')) return 'authentication'
    if (key.startsWith('virtual_')) return 'storage'
    return 'hygiene'
  }

  return (
    allDirectives('PLACEHOLDER')
      // `myhostname` is per-host, so an exact match against a placeholder is
      // meaningless. It is covered by its own control below.
      .filter((d: PostfixDirective) => d.key !== 'myhostname')
      .map((directive) => {
        const options = {
          title: directive.key,
          category: categoryFor(directive.key),
          severity: severityFor(directive.key),
          why:
            directive.why ??
            'Set by the platform bootstrap; a host missing it was built by a path that has since been corrected.',
        }

        if (LIST_VALUED.has(directive.key)) {
          return postfixMatching(
            `postfix.${directive.key}`,
            directive.key,
            (value) =>
              Boolean(value && containsAllElements(value, directive.value)),
            {
              ...options,
              remedy: `ensure ${directive.value} is present in ${directive.key}`,
            },
          )
        }

        return postfixExact(
          `postfix.${directive.key}`,
          directive.key,
          directive.value,
          options,
        )
      })
  )
}

/**
 * Controls that are not a simple equality against the builder output.
 */
export const EXTRA_CONTROLS: Control[] = [
  {
    id: 'postfix.myhostname_fqdn',
    title: 'myhostname is a fully qualified name',
    source: 'postfix',
    category: 'hygiene',
    severity: 'critical',
    why: 'A bare hostname in HELO is rejected outright by several large receivers.',
    remedy: 'postconf -e "myhostname = <fqdn>"',
    evaluate: (config) => {
      if (!config.postfix) return null
      const observed = get(config.postfix, 'myhostname') ?? ''
      return {
        pass: observed.includes('.') && !observed.endsWith('.'),
        observed: observed || '(unset)',
      }
    },
  },
  postfixMatching(
    'postfix.postscreen_enabled',
    'postscreen_dnsbl_sites',
    (v) => Boolean(v && v.trim().length > 0),
    {
      title: 'postscreen rejects known-bad clients before the SMTP engine',
      category: 'abuse',
      severity: 'medium',
      why: 'Without postscreen every bot gets a full smtpd process, which is how a small host gets buried under inbound spam.',
      remedy:
        'postconf -e "postscreen_dnsbl_sites = zen.spamhaus.org*3" and enable postscreen in master.cf',
    },
  ),
  postfixMatching(
    'postfix.no_open_relay',
    'smtpd_recipient_restrictions',
    (v) => Boolean(v && /reject_unauth_destination/.test(v)),
    {
      title: 'Not an open relay',
      category: 'abuse',
      severity: 'critical',
      why: 'Without reject_unauth_destination the host relays for anyone, which ends in a blocklist within hours.',
      remedy:
        'postconf -e "smtpd_recipient_restrictions = permit_sasl_authenticated,reject_unauth_destination"',
    },
  ),
  {
    id: 'opendkim.canonicalization',
    title: 'DKIM canonicalization is relaxed/relaxed',
    source: 'opendkim',
    category: 'authentication',
    severity: 'critical',
    why: 'The packaged default is relaxed/simple, and the simple body half invalidates the signature on any whitespace change in transit. Every cloud-init-built host in this estate signed that way.',
    remedy: "Set 'Canonicalization relaxed/relaxed' in /etc/opendkim.conf",
    evaluate: (config) => {
      if (!config.opendkim) return null
      const observed = get(config.opendkim, 'Canonicalization') ?? '(unset)'
      return { pass: observed === 'relaxed/relaxed', observed }
    },
  },
  {
    id: 'opendkim.oversign_from',
    title: 'From header is oversigned',
    source: 'opendkim',
    category: 'authentication',
    severity: 'high',
    why: 'Without oversigning, a relay can append a second From header that the signature still covers, enabling a replay.',
    remedy: "Set 'OversignHeaders From' in /etc/opendkim.conf",
    evaluate: (config) => {
      if (!config.opendkim) return null
      const observed = get(config.opendkim, 'OversignHeaders') ?? '(unset)'
      return { pass: /From/i.test(observed), observed }
    },
  },
  {
    id: 'dovecot.ssl_required',
    title: 'Dovecot requires TLS',
    source: 'dovecot',
    category: 'transport',
    severity: 'critical',
    why: 'Plaintext IMAP exposes every mailbox password on the wire.',
    remedy: 'Set ssl = required in /etc/dovecot/conf.d/10-ssl.conf',
    evaluate: (config) => {
      if (!config.dovecot) return null
      const observed = get(config.dovecot, 'ssl') ?? '(unset)'
      return { pass: observed === 'required', observed }
    },
  },
  {
    id: 'dovecot.no_plaintext_auth',
    title: 'Plaintext auth is disabled without TLS',
    source: 'dovecot',
    category: 'authentication',
    severity: 'high',
    why: 'disable_plaintext_auth = no allows a password to cross the network in the clear.',
    remedy: 'Set disable_plaintext_auth = yes',
    evaluate: (config) => {
      if (!config.dovecot) return null
      const observed =
        get(config.dovecot, 'disable_plaintext_auth') ?? '(unset)'
      // Dovecot's own default is `yes`, so unset is a pass here — unlike most
      // controls, where unset means the bootstrap never ran.
      return { pass: observed !== 'no', observed }
    },
  },
  {
    id: 'dovecot.ssl_min_protocol',
    title: 'Dovecot TLS floor is above TLS 1.1',
    source: 'dovecot',
    category: 'transport',
    severity: 'high',
    why: 'TLS 1.0 and 1.1 are reported as failures by TLS-RPT and rejected outright by some clients.',
    remedy: 'Set ssl_min_protocol = TLSv1.2',
    evaluate: (config) => {
      if (!config.dovecot) return null
      const observed = get(config.dovecot, 'ssl_min_protocol') ?? '(unset)'
      return { pass: /TLSv1\.[23]/.test(observed), observed }
    },
  },
]

export function allControls(): Control[] {
  return [...builtControls(), ...EXTRA_CONTROLS]
}

// ============================================
// Scoring
// ============================================

export interface ControlResult {
  id: string
  title: string
  source: Source
  category: Category
  severity: Severity
  status: 'pass' | 'fail' | 'unknown'
  observed: string | null
  remedy: string
  why: string
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F'

export interface ConfigScore {
  score: number
  grade: Grade
  /** Share of controls that could actually be evaluated, 0..1. */
  coverage: number
  passed: number
  failed: number
  unknown: number
  /** Failing controls, worst first. */
  failures: ControlResult[]
  results: ControlResult[]
  byCategory: Array<{ category: Category; score: number; failed: number }>
  /** Set when a critical failure capped the grade below what the score implies. */
  cappedBy?: string
}

/**
 * A single failing critical control caps the grade at D.
 *
 * "DKIM is misconfigured but 40 other settings are right" is not a B. The
 * whole reason this harness exists is that a host can look healthy on every
 * outside measure while signing mail nobody can verify.
 */
export const CRITICAL_FAILURE_CEILING: Grade = 'D'

const GRADE_FLOORS: Array<{ grade: Grade; min: number }> = [
  { grade: 'A', min: 95 },
  { grade: 'B', min: 85 },
  { grade: 'C', min: 70 },
  { grade: 'D', min: 50 },
  { grade: 'F', min: 0 },
]

function gradeFor(score: number): Grade {
  return GRADE_FLOORS.find((floor) => score >= floor.min)?.grade ?? 'F'
}

const GRADE_ORDER: Grade[] = ['A', 'B', 'C', 'D', 'F']

function worseOf(a: Grade, b: Grade): Grade {
  return GRADE_ORDER.indexOf(a) >= GRADE_ORDER.indexOf(b) ? a : b
}

export function scoreConfig(
  config: HostConfig,
  controls: Control[] = allControls(),
): ConfigScore {
  const results: ControlResult[] = controls.map((control) => {
    const outcome = control.evaluate(config)
    return {
      id: control.id,
      title: control.title,
      source: control.source,
      category: control.category,
      severity: control.severity,
      status: outcome === null ? 'unknown' : outcome.pass ? 'pass' : 'fail',
      observed: outcome?.observed ?? null,
      remedy: control.remedy,
      why: control.why,
    }
  })

  const evaluated = results.filter((r) => r.status !== 'unknown')
  const weightOf = (r: ControlResult) => SEVERITY_WEIGHT[r.severity]

  const totalWeight = evaluated.reduce((sum, r) => sum + weightOf(r), 0)
  const passedWeight = evaluated
    .filter((r) => r.status === 'pass')
    .reduce((sum, r) => sum + weightOf(r), 0)

  // An unevaluable control is excluded from the denominator, not counted as a
  // pass or a fail. A host we could not read is neither compliant nor broken.
  const score =
    totalWeight === 0 ? 0 : Math.round((passedWeight / totalWeight) * 100)
  const coverage = results.length === 0 ? 0 : evaluated.length / results.length

  const failures = evaluated
    .filter((r) => r.status === 'fail')
    .sort(
      (a, b) =>
        GRADE_ORDER.length * (weightOf(b) - weightOf(a)) ||
        a.id.localeCompare(b.id),
    )

  const criticalFailure = failures.find((r) => r.severity === 'critical')
  let grade = totalWeight === 0 ? 'F' : gradeFor(score)
  if (criticalFailure) grade = worseOf(grade, CRITICAL_FAILURE_CEILING)

  const categories = [...new Set(results.map((r) => r.category))]
  const byCategory = categories.map((category) => {
    const inCategory = evaluated.filter((r) => r.category === category)
    const weight = inCategory.reduce((sum, r) => sum + weightOf(r), 0)
    const passed = inCategory
      .filter((r) => r.status === 'pass')
      .reduce((sum, r) => sum + weightOf(r), 0)
    return {
      category,
      score: weight === 0 ? 0 : Math.round((passed / weight) * 100),
      failed: inCategory.filter((r) => r.status === 'fail').length,
    }
  })

  return {
    score,
    grade,
    coverage: Math.round(coverage * 1000) / 1000,
    passed: evaluated.filter((r) => r.status === 'pass').length,
    failed: failures.length,
    unknown: results.length - evaluated.length,
    failures,
    results,
    byCategory,
    cappedBy: criticalFailure?.id,
  }
}

/**
 * Compare two hosts, control by control.
 *
 * The plan's acceptance test is exactly this: run the scorer against `bud` and
 * against a cloud-init-built `mail-N` and confirm it reports the six settings
 * that were measured as divergent.
 */
export interface ConfigDiff {
  id: string
  title: string
  severity: Severity
  left: string | null
  right: string | null
}

export function diffConfigs(
  left: HostConfig,
  right: HostConfig,
  controls: Control[] = allControls(),
): ConfigDiff[] {
  const a = scoreConfig(left, controls)
  const b = scoreConfig(right, controls)
  const byId = new Map(b.results.map((r) => [r.id, r]))

  return a.results
    .filter((result) => {
      const other = byId.get(result.id)
      return other && other.observed !== result.observed
    })
    .map((result) => ({
      id: result.id,
      title: result.title,
      severity: result.severity,
      left: result.observed,
      right: byId.get(result.id)?.observed ?? null,
    }))
}
