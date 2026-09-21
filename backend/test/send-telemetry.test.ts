import { describe, it, expect } from 'vitest'
import {
  attributeBounces,
  classifyByDomain,
  classifyByMx,
  classifyDomains,
  domainOf,
  projectSends,
  rollupDaily,
  runSendTelemetry,
  BOUNCE_ATTRIBUTION_WINDOW_MS,
  type BounceRef,
  type DailyCount,
  type MxResolver,
  type OutboundMirror,
  type Receiver,
  type SendLogRow,
  type SendRef,
  type SendTelemetryDeps,
} from '@/services/send-telemetry.service'

describe('domainOf', () => {
  it('takes the last @, so a quoted local part does not break it', () => {
    expect(domainOf('"odd@name"@example.com')).toBe('example.com')
  })

  it('returns null for something that is not an address', () => {
    expect(domainOf('not-an-address')).toBeNull()
    expect(domainOf('trailing@')).toBeNull()
  })
})

describe('classifyByDomain', () => {
  it('recognises consumer domains', () => {
    expect(classifyByDomain('a@gmail.com')).toBe('Google')
    expect(classifyByDomain('a@hotmail.com')).toBe('Microsoft')
    expect(classifyByDomain('a@aol.com')).toBe('Yahoo/AOL')
  })

  it('does not substring-match a lookalike domain', () => {
    // `mygoogle-alternative.com` is not Google and `notyahoo.example` is not
    // Yahoo. A substring match would file both under a provider whose bounce
    // numerator they can never contribute to.
    expect(classifyByDomain('a@mygoogle-alternative.com')).toBeNull()
    expect(classifyByDomain('a@notyahoo.example')).toBeNull()
  })

  it('returns null for a corporate domain, which needs a lookup', () => {
    expect(classifyByDomain('a@acme.com')).toBeNull()
  })
})

describe('classifyByMx', () => {
  it('identifies Workspace and Microsoft 365 tenants by their MX', () => {
    expect(classifyByMx(['aspmx.l.google.com'])).toBe('Google')
    expect(classifyByMx(['acme-com.mail.protection.outlook.com'])).toBe(
      'Microsoft',
    )
    expect(classifyByMx(['mta7.am0.yahoodns.net'])).toBe('Yahoo/AOL')
  })

  it('calls a resolved but unrecognised MX "other", not "unknown"', () => {
    // These are different facts: one is some other provider, the other is a
    // failed lookup.
    expect(classifyByMx(['mx.protonmail.ch'])).toBe('other')
  })

  it('returns null when nothing resolved', () => {
    expect(classifyByMx([])).toBeNull()
  })
})

describe('classifyDomains', () => {
  const resolver = (map: Record<string, string[]>): MxResolver => ({
    resolve: async (domain) => map[domain] ?? [],
  })

  it('does not look up a consumer domain', () => {
    let calls = 0
    const mx: MxResolver = {
      resolve: async () => {
        calls += 1
        return []
      },
    }
    return classifyDomains(['gmail.com'], mx).then((result) => {
      expect(result.get('gmail.com')).toBe('Google')
      expect(calls).toBe(0)
    })
  })

  it('classifies a corporate Workspace domain as Google', async () => {
    const result = await classifyDomains(
      ['acme.com'],
      resolver({ 'acme.com': ['aspmx.l.google.com'] }),
    )
    expect(result.get('acme.com')).toBe('Google')
  })

  it('maps an unresolvable domain to unknown, never to other', async () => {
    // This is the whole point of the distinction. Bucketing a failed lookup as
    // `other` moves its sends out of Google's denominator while its bounces —
    // labelled from the DSN, where Google names itself — stay in Google's
    // numerator. Google's bounce rate then rises for no reason but a DNS
    // timeout.
    const result = await classifyDomains(['gone.example'], resolver({}))
    expect(result.get('gone.example')).toBe('unknown')
  })

  it('survives a resolver that throws', async () => {
    const mx: MxResolver = {
      resolve: async () => {
        throw new Error('ESERVFAIL')
      },
    }
    const result = await classifyDomains(['boom.example'], mx)
    expect(result.get('boom.example')).toBe('unknown')
  })

  it('resolves in parallel, bounded by the concurrency limit', async () => {
    // Sequentially this is the slowest step in a backfill by two orders of
    // magnitude — the first attempt wrote zero rows in five minutes while one
    // batch resolved ~1,500 domains one at a time.
    let inFlight = 0
    let peak = 0
    const mx: MxResolver = {
      resolve: async (domain) => {
        inFlight += 1
        peak = Math.max(peak, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 1))
        inFlight -= 1
        return [`mx.${domain}`]
      },
    }
    const domains = Array.from({ length: 20 }, (_, i) => `d${i}.example`)
    const result = await classifyDomains(domains, mx, 5)
    expect(result.size).toBe(20)
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThanOrEqual(5)
  })

  it('resolves each distinct domain once, whatever the case', async () => {
    let calls = 0
    const mx: MxResolver = {
      resolve: async () => {
        calls += 1
        return ['aspmx.l.google.com']
      },
    }
    await classifyDomains(['Acme.com', 'acme.com', 'ACME.COM'], mx)
    expect(calls).toBe(1)
  })
})

// ===========================================================================

const mirror = (over: Partial<OutboundMirror> = {}): OutboundMirror => ({
  id: 'ie_1',
  organizationId: 'org_1',
  inboxId: 'inb_1',
  toAddress: 'lead@gmail.com',
  subject: 'Hello',
  messageId: '<a@mail>',
  campaignId: 'camp_1',
  receivedAt: new Date('2026-09-01T10:00:00Z'),
  ...over,
})

describe('projectSends', () => {
  const receivers = new Map<string, Receiver>([['gmail.com', 'Google']])

  it('projects a mirror into a send row', () => {
    const { rows } = projectSends([mirror()], receivers)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      toEmail: 'lead@gmail.com',
      provider: 'Google',
      status: 'sent',
      messageId: '<a@mail>',
    })
    expect(rows[0].metadata).toMatchObject({
      source: 'inbound_email_mirror',
      inboundEmailId: 'ie_1',
    })
  })

  it('drops a mirror with no Message-ID rather than inventing one', () => {
    // A row without a Message-ID can never be matched to a DSN or an FBL
    // complaint, so it would sit in the denominator forever, quietly
    // depressing every rate computed from it.
    const { rows, skippedNoMessageId } = projectSends(
      [mirror({ messageId: null })],
      receivers,
    )
    expect(rows).toEqual([])
    expect(skippedNoMessageId).toBe(1)
  })

  it('lowercases the recipient so bounce matching can join on it', () => {
    const { rows } = projectSends(
      [mirror({ toAddress: 'Lead@Gmail.com' })],
      receivers,
    )
    expect(rows[0].toEmail).toBe('lead@gmail.com')
  })

  it('falls back to unknown for a domain that was never classified', () => {
    const { rows } = projectSends(
      [mirror({ toAddress: 'x@nowhere.example' })],
      receivers,
    )
    expect(rows[0].provider).toBe('unknown')
  })
})

// ===========================================================================

const send = (id: string, toEmail: string, sentAt: string): SendRef => ({
  id,
  toEmail,
  sentAt: new Date(sentAt),
})
const bounce = (
  id: string,
  recipientEmail: string,
  createdAt: string,
): BounceRef => ({
  id,
  recipientEmail,
  createdAt: new Date(createdAt),
  bounceType: 'soft',
})

describe('attributeBounces', () => {
  it('matches a bounce to the send that preceded it', () => {
    const { attributions, unmatched } = attributeBounces(
      [bounce('b1', 'lead@gmail.com', '2026-09-01T14:48:00Z')],
      [send('s1', 'lead@gmail.com', '2026-09-01T10:00:00Z')],
    )
    expect(attributions).toEqual([
      { bounceId: 'b1', sendLogId: 's1', gapMs: 4.8 * 60 * 60 * 1000 },
    ])
    expect(unmatched).toBe(0)
  })

  it('never matches a bounce to a send that came after it', () => {
    const { attributions, unmatched } = attributeBounces(
      [bounce('b1', 'lead@gmail.com', '2026-09-01T09:00:00Z')],
      [send('s1', 'lead@gmail.com', '2026-09-01T10:00:00Z')],
    )
    expect(attributions).toEqual([])
    expect(unmatched).toBe(1)
  })

  it('refuses a send older than the attribution window', () => {
    const tooOld = new Date(
      new Date('2026-09-05T10:00:00Z').getTime() -
        BOUNCE_ATTRIBUTION_WINDOW_MS -
        1000,
    )
    const { unmatched } = attributeBounces(
      [bounce('b1', 'lead@gmail.com', '2026-09-05T10:00:00Z')],
      [{ id: 's1', toEmail: 'lead@gmail.com', sentAt: tooOld }],
    )
    expect(unmatched).toBe(1)
  })

  it('claims each send at most once, so two bounces cannot double-count it', () => {
    // Otherwise one send would be marked bounced twice and the bounce rate for
    // that day would exceed the number of messages actually sent.
    const { attributions, unmatched } = attributeBounces(
      [
        bounce('b1', 'lead@gmail.com', '2026-09-01T12:00:00Z'),
        bounce('b2', 'lead@gmail.com', '2026-09-01T13:00:00Z'),
      ],
      [send('s1', 'lead@gmail.com', '2026-09-01T10:00:00Z')],
    )
    expect(attributions).toHaveLength(1)
    expect(attributions[0].bounceId).toBe('b1')
    expect(unmatched).toBe(1)
  })

  it('gives the earliest bounce the earliest plausible send', () => {
    const { attributions } = attributeBounces(
      [
        bounce('b2', 'lead@gmail.com', '2026-09-02T12:00:00Z'),
        bounce('b1', 'lead@gmail.com', '2026-09-01T12:00:00Z'),
      ],
      [
        send('s1', 'lead@gmail.com', '2026-09-01T10:00:00Z'),
        send('s2', 'lead@gmail.com', '2026-09-02T10:00:00Z'),
      ],
    )
    expect(attributions).toEqual([
      { bounceId: 'b1', sendLogId: 's1', gapMs: 2 * 60 * 60 * 1000 },
      { bounceId: 'b2', sendLogId: 's2', gapMs: 2 * 60 * 60 * 1000 },
    ])
  })

  it('matches case-insensitively on the recipient', () => {
    const { attributions } = attributeBounces(
      [bounce('b1', 'Lead@Gmail.com', '2026-09-01T12:00:00Z')],
      [send('s1', 'lead@gmail.com', '2026-09-01T10:00:00Z')],
    )
    expect(attributions).toHaveLength(1)
  })

  it('counts a bounce with no send at all as unmatched', () => {
    const { unmatched } = attributeBounces(
      [bounce('b1', 'stranger@gmail.com', '2026-09-01T12:00:00Z')],
      [send('s1', 'lead@gmail.com', '2026-09-01T10:00:00Z')],
    )
    expect(unmatched).toBe(1)
  })
})

// ===========================================================================

describe('rollupDaily', () => {
  it('computes delivered as sent minus bounced', () => {
    const days = rollupDaily([
      { date: '2026-09-01', provider: 'Google', sent: 100, bounced: 22 },
    ])
    expect(days[0]).toEqual({
      date: '2026-09-01',
      provider: 'Google',
      sent: 100,
      delivered: 78,
      bounced: 22,
      deliveryRate: 0.78,
    })
  })

  it('does not divide by zero on a day with no sends', () => {
    const days = rollupDaily([
      { date: '2026-09-01', provider: 'Google', sent: 0, bounced: 0 },
    ])
    expect(days[0].deliveryRate).toBe(0)
  })

  it('never reports negative delivered', () => {
    // Attribution is a heuristic against a window; a day boundary can put more
    // bounces in a bucket than sends. Clamping keeps the rate in [0,1] instead
    // of rendering a negative bar.
    const days = rollupDaily([
      { date: '2026-09-01', provider: 'Google', sent: 5, bounced: 9 },
    ])
    expect(days[0].delivered).toBe(0)
    expect(days[0].deliveryRate).toBe(0)
  })

  it('keeps unknown as its own bucket rather than folding it into other', () => {
    const counts: DailyCount[] = [
      { date: '2026-09-01', provider: 'unknown', sent: 40, bounced: 4 },
      { date: '2026-09-01', provider: 'other', sent: 10, bounced: 1 },
    ]
    const days = rollupDaily(counts)
    expect(days.map((d) => d.provider)).toEqual(['unknown', 'other'])
  })
})

// ===========================================================================

describe('runSendTelemetry', () => {
  function deps(over: Partial<SendTelemetryDeps> = {}) {
    const state = {
      inserted: 0,
      linked: 0,
      providerDays: 0,
      batches: 0,
      rows: [] as SendLogRow[],
    }
    const base: SendTelemetryDeps = {
      fetchUnprojectedMirrors: async () => {
        state.batches += 1
        return state.batches === 1 ? [mirror()] : []
      },
      insertSendLogs: async (rows) => {
        state.inserted += rows.length
        state.rows.push(...rows)
        return rows.length
      },
      fetchUnattributedBounces: async () => [],
      fetchSendsForRecipients: async () => [],
      linkBounces: async (a) => {
        state.linked += a.length
        return a.length
      },
      countDaily: async () => [],
      writeProviderDays: async (_org, days) => {
        state.providerDays += days.length
        return days.length
      },
      mx: { resolve: async () => ['aspmx.l.google.com'] },
      now: () => new Date('2026-09-21T00:00:00Z'),
      log: () => {},
      ...over,
    }
    return { deps: base, state }
  }

  it('projects a batch and stops when the source runs dry', async () => {
    const { deps: d, state } = deps()
    const summary = await runSendTelemetry(d, 'org_1', { batchSize: 10 })
    expect(summary.mirrorsRead).toBe(1)
    expect(summary.sendsWritten).toBe(1)
    expect(state.inserted).toBe(1)
  })

  it('writes nothing on a dry run', async () => {
    const { deps: d, state } = deps()
    const summary = await runSendTelemetry(d, 'org_1', {
      batchSize: 10,
      dryRun: true,
    })
    expect(summary.sendsWritten).toBe(1)
    expect(state.inserted).toBe(0)
    expect(state.providerDays).toBe(0)
  })

  it('stops after one batch on a dry run rather than looping forever', async () => {
    // Nothing is written, so the same rows come back every time. Without the
    // guard this spins until maxBatches on an unbounded source.
    let calls = 0
    const { deps: d } = deps({
      fetchUnprojectedMirrors: async () => {
        calls += 1
        return [mirror()]
      },
    })
    await runSendTelemetry(d, 'org_1', {
      batchSize: 1,
      dryRun: true,
      maxBatches: 50,
    })
    expect(calls).toBe(1)
  })

  it('never resolves DNS during projection, whatever the batch count', async () => {
    // Classification and projection have opposite resource profiles —
    // thousands of lookups with no database work, versus bulk inserts with
    // none at all. Interleaving them killed the first two backfills: the pool
    // could not hand out a connection for a write while lookups were in
    // flight, and the run died on an acquire timeout. DNS belongs to
    // `classifyRecipientDomains` alone.
    let resolves = 0
    let batch = 0
    const { deps: d } = deps({
      fetchUnprojectedMirrors: async () => {
        batch += 1
        return batch <= 3
          ? [
              mirror({
                id: `ie_${batch}`,
                messageId: `<${batch}@m>`,
                toAddress: 'x@acme.com',
              }),
            ]
          : []
      },
      mx: {
        resolve: async () => {
          resolves += 1
          return ['aspmx.l.google.com']
        },
      },
      receiverCache: {
        load: async () => new Map([['acme.com', 'Google' as Receiver]]),
        save: async () => {},
      },
    })
    const summary = await runSendTelemetry(d, 'org_1', { batchSize: 1 })
    expect(summary.mirrorsRead).toBe(3)
    expect(resolves).toBe(0)
  })

  it('labels an uncached domain unknown rather than guessing at other', async () => {
    const { deps: d, state } = deps({
      fetchUnprojectedMirrors: async () => {
        return [mirror({ toAddress: 'x@never-seen.example' })]
      },
      receiverCache: { load: async () => new Map(), save: async () => {} },
    })
    await runSendTelemetry(d, 'org_1', { batchSize: 10 })
    expect(state.rows[0].provider).toBe('unknown')
  })

  it('links bounces to the sends it just wrote', async () => {
    const { deps: d, state } = deps({
      fetchUnattributedBounces: async () => [
        bounce('b1', 'lead@gmail.com', '2026-09-01T14:00:00Z'),
      ],
      fetchSendsForRecipients: async () => [
        send('s1', 'lead@gmail.com', '2026-09-01T10:00:00Z'),
      ],
    })
    const summary = await runSendTelemetry(d, 'org_1', { batchSize: 10 })
    expect(summary.bouncesLinked).toBe(1)
    expect(summary.bouncesUnmatched).toBe(0)
    expect(state.linked).toBe(1)
  })

  it('re-labels rows written before their domain was classified', async () => {
    // Projection and classification advance independently, and the projection
    // skips mirrors that already have a row — so without this a row written
    // one minute too early stays `unknown` forever. A run that died partway
    // left 1,910 rows in exactly that state.
    let reclassified = 0
    const { deps: d } = deps({
      reclassifyUnknownSends: async () => {
        reclassified = 42
        return 42
      },
    })
    const summary = await runSendTelemetry(d, 'org_1', { batchSize: 10 })
    expect(summary.sendsReclassified).toBe(42)
    expect(reclassified).toBe(42)
  })

  it('does not re-label anything on a dry run', async () => {
    let called = false
    const { deps: d } = deps({
      reclassifyUnknownSends: async () => {
        called = true
        return 5
      },
    })
    const summary = await runSendTelemetry(d, 'org_1', {
      batchSize: 10,
      dryRun: true,
    })
    expect(called).toBe(false)
    expect(summary.sendsReclassified).toBe(0)
  })

  it('reports how many domains could not be classified', async () => {
    const { deps: d } = deps({
      fetchUnprojectedMirrors: async () => {
        return [mirror({ toAddress: 'x@gone.example' })]
      },
      mx: { resolve: async () => [] },
    })
    const summary = await runSendTelemetry(d, 'org_1', {
      batchSize: 10,
      dryRun: true,
    })
    expect(summary.domainsClassified).toBe(1)
    expect(summary.unknownDomains).toBe(1)
  })
})
