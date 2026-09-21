import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  RBL_ZONES,
  RBL_ZONES_BY_NAME,
  resolveDelistUrl,
  type RblZone,
} from '@shared/types/src'

/**
 * The catalog has to stay in step with the Python checker that produces the
 * results.
 *
 * `rbl-monitor/checker.py` queries the zones; `RBL_ZONES` says what a listing on
 * each one means. The join key between the two systems is the display name, as
 * a bare string, in two languages. Nothing but a test stops them drifting — and
 * a drifted name does not error, it silently falls through to tier 3, so a
 * Spamhaus listing would quietly stop setting `ip_address.status`.
 *
 * This reads the Python source rather than mocking it, because the failure this
 * guards against is precisely one file changing without the other.
 */

// vitest runs with `root: backend`, so the repo root is one level up.
// `process.cwd()` rather than `import.meta.url` because tsconfig's module
// setting rejects import.meta, and test files are now typechecked.
const checkerPath = resolve(process.cwd(), '../rbl-monitor/checker.py')

function zoneNamesFromChecker(): string[] {
  const src = readFileSync(checkerPath, 'utf8')
  // Two shapes in the source:
  //   ("{rev}.b.barracudacentral.org", "Barracuda"),
  //   (f"{{rev}}.{dqs_key}.zen.dq.spamhaus.net", "Spamhaus ZEN"),
  // The f-string form doubles the braces, so both must be accepted — the first
  // version of this regex matched only the plain form and reported all seven
  // Spamhaus zones as orphaned.
  const matches = src.matchAll(
    /\(\s*f?"\{\{?(?:rev|domain)\}\}?[^"]*",\s*\n?\s*"([^"]+)",?\s*\)/g,
  )
  return [...matches].map((m) => m[1])
}

describe('RBL catalog', () => {
  const checkerNames = zoneNamesFromChecker()

  it('reads a plausible number of zones out of the checker', () => {
    // Guards the regex itself: if it stops matching, every other assertion
    // here would pass vacuously.
    expect(checkerNames.length).toBeGreaterThan(30)
  })

  it('knows every zone the checker queries', () => {
    const unknown = checkerNames.filter((n) => !RBL_ZONES_BY_NAME.has(n))
    expect(unknown).toEqual([])
  })

  it('does not carry zones the checker no longer queries', () => {
    const inChecker = new Set(checkerNames)
    const orphaned = RBL_ZONES.filter((z) => !inChecker.has(z.name)).map(
      (z) => z.name,
    )
    expect(orphaned).toEqual([])
  })

  it('has no SORBS zone in either system', () => {
    // Proofpoint shut SORBS down on 2024-06-05 and emptied the zones, so every
    // query returns NXDOMAIN — which reads as "clean". A dead blocklist can
    // only ever contribute a false pass.
    expect(RBL_ZONES.filter((z) => /sorbs/i.test(z.name))).toEqual([])
    expect(checkerNames.filter((n) => /sorbs/i.test(n))).toEqual([])
  })
})

describe('tiering', () => {
  const tier = (name: string): RblZone => {
    const z = RBL_ZONES_BY_NAME.get(name)
    if (!z) throw new Error(`missing zone ${name}`)
    return z
  }

  it('puts the lists major receivers actually consult at tier 1', () => {
    for (const name of [
      'Spamhaus ZEN',
      'Spamhaus SBL',
      'Spamhaus XBL',
      'Barracuda',
      'Abusix Black',
    ]) {
      expect(tier(name).severityTier, name).toBe(1)
    }
  })

  it('keeps UCEPROTECT out of tier 1 entirely', () => {
    // L2 lists a whole netblock for a neighbour's behaviour and L3 a whole
    // autonomous system. Letting either set `ip_address.status` would block the
    // estate on somebody else's sending.
    expect(tier('UCEPROTECT L1').severityTier).toBe(3)
    expect(tier('UCEPROTECT L2').severityTier).toBe(3)
    expect(tier('UCEPROTECT L3').severityTier).toBe(3)
  })

  it('never suggests paying for removal', () => {
    for (const z of RBL_ZONES.filter((x) => x.delistMethod === 'never_pay')) {
      expect(z.note, z.name).toMatch(/never pay|nothing we do/i)
    }
  })

  it('treats the new-domain lists as expected noise, not reputation', () => {
    // Every freshly registered sending domain trips these. Scoring them would
    // penalise the estate for doing the one thing it is supposed to do.
    expect(tier('SEM FRESH').delistMethod).toBe('auto_expire')
    expect(tier('Spamhaus ZRD').delistMethod).toBe('auto_expire')
    expect(tier('SEM FRESH').severityTier).toBe(3)
  })

  it('marks the self-clearing lists so nothing tries to submit to them', () => {
    const spamcop = tier('SpamCop')
    expect(spamcop.delistMethod).toBe('auto_expire')
    expect(spamcop.autoExpiryHours).toBe(24)
  })

  it('flags Spamhaus as human-submitted only', () => {
    // Spamhaus blocks and penalises scripted delisting attempts.
    expect(tier('Spamhaus ZEN').delistMethod).toBe('form')
    expect(tier('Spamhaus ZEN').note).toMatch(/human/i)
  })

  it('gives every zone a tier and a delist method', () => {
    for (const z of RBL_ZONES) {
      expect([1, 2, 3], z.name).toContain(z.severityTier)
      expect(['form', 'auto_expire', 'none', 'never_pay'], z.name).toContain(
        z.delistMethod,
      )
    }
  })

  it('gives every tier-1 zone somewhere to go when listed', () => {
    for (const z of RBL_ZONES.filter((x) => x.severityTier === 1)) {
      expect(z.delistUrl, z.name).toBeTruthy()
    }
  })
})

describe('resolveDelistUrl', () => {
  it('substitutes and escapes the target', () => {
    expect(
      resolveDelistUrl(RBL_ZONES_BY_NAME.get('Spamhaus ZEN'), '46.224.61.102'),
    ).toBe('https://check.spamhaus.org/listed/?searchterm=46.224.61.102')
  })

  it('returns null when a zone has no removal process', () => {
    expect(resolveDelistUrl(RBL_ZONES_BY_NAME.get('DAN Tor'), '1.2.3.4')).toBe(
      null,
    )
    expect(resolveDelistUrl(undefined, '1.2.3.4')).toBe(null)
  })
})
