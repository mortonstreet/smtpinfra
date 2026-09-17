# IP Migration & Deliverability Recovery Plan

**Written:** 2026-09-16
**Status:** proposed — no infrastructure changes made
**Audit source:** production DB, 30-day window (see `/api/reputation/:orgId/domains/burn`)

---

## What happened

| Date | Event |
|---|---|
| 2026-08-07 | Server `bud` provisioned on Hetzner, IP `46.224.61.102` |
| 2026-08-09 | **All 360 mailboxes created in a single day** across 90 domains |
| 2026-08-10 | Sending begins at ~3,600/day. Bounce rate 3.6% |
| 2026-08-14 | Bounce rate 8.0% |
| 2026-08-16 | Bounce rate 18.6% |
| 2026-09-16 | Bounce rate **25.6%**, 34.4% over the full 30-day window |

**Zero mailboxes have a warmup config** (`inbox.warmupConfig IS NULL` for all 360).

A brand-new IP went from no sending history to thousands of messages per day, from 360 mailboxes that did not exist a week earlier, across 90 domains that shared that single IP. Gmail's classifier flagged it within five days and has not relented:

> `550-5.7.1 [46.224.61.102 12] Gmail has detected that this message is likely unsolicited mail.`

Google issues 21,400 of the 24,923 rejections. Microsoft only 466. This is a Google reputation problem specifically.

## What is *not* the problem

- **Not the domains.** 78 domains with meaningful volume cluster at 29.8% mean spam-block rate, stddev 5.35. No outliers. Every domain inherits the IP's reputation. Buying new domains and pointing them at the same IP reproduces the failure exactly.
- **Not DNS authentication.** Every domain passes SPF, DKIM and DMARC. Zero failures.
- **Not volume.** 4–19 sends per mailbox per day is modest. The configured limit is 100/day.
- **Not blocklists.** Only 59 of 24,923 bounces cite an RBL. The IP is not widely listed — Google is making its own reputation judgement.

## The constraint that shapes everything

**360 mailboxes and 90 domains on one IP.** The IP is the unit of reputation that Google is acting on, so all 360 mailboxes share a single fate. There is no way to isolate a bad actor, no way to ramp one segment independently, and no blast radius control. This must not be rebuilt the same way.

---

## Plan

### Phase 0 — Stop the damage (immediately)

1. **Pause outbound from `46.224.61.102`.** Every additional rejection reinforces Google's classification. The bounce-rate circuit breaker (`sending-guard.service.ts`) does this automatically once deployed — it currently evaluates the IP at 46.3% over 24h and returns `allowed: false`.
2. Note this halts *all* outbound, since all 360 mailboxes are on that IP. That is the correct outcome, but it is a business decision to make consciously rather than discover.
3. Keep IMAP sync running. Bounce ingestion is now the feedback signal.

### Phase 1 — Rebuild the sending estate (week 1)

**Provider.** Do not re-provision on Hetzner for cold outbound. Hetzner ranges carry heavy bulk-mail association and many receivers pre-penalize them. Prefer a provider that sells dedicated outbound IPs with reputation history and publishes an abuse policy — or a reputable ESP relay if the volume justifies it. Existing integrations: Hetzner, Contabo, Vultr, OVH, RareCloud, ColoCrossing.

**IP topology.** Replace one-IP-for-everything with a fleet:

| | Current | Target |
|---|---|---|
| Mailboxes per IP | 360 | **20–30** |
| Domains per IP | 90 | **5–8** |
| IPs | 1 | **12–18** |

This caps blast radius: one burned IP costs ~25 mailboxes, not the entire operation, and lets you ramp cohorts independently and compare them.

**Do not reuse the burned IP.** Google reputation recovery on a flagged IP takes weeks of near-zero volume with no guarantee. Release it.

### Phase 2 — Warm up properly (weeks 1–6)

This is the step that was skipped. `warmupConfig` must be populated and `warmupWorker` actually running.

Per-mailbox daily ceiling, stepped:

| Week | Sends/mailbox/day |
|---|---|
| 1 | 5 |
| 2 | 10 |
| 3 | 20 |
| 4 | 30 |
| 5 | 40 |
| 6+ | 50 (cap) |

Rules:
- Stagger mailbox creation. Do not create 360 mailboxes in one day again — spread cohorts over weeks so the IP's sending curve looks organic.
- Seed-network traffic first, with replies, before any cold volume.
- **Gate every step increase on the real bounce rate**, now that `bounce_log` is populated. Do not advance a cohort above 2%.
- Hold the daily cap at 50, not the current configured 100.

### Phase 3 — Fix the inputs (parallel)

Warmup on a fresh IP will not survive bad content or a bad list.

- **List quality.** 282 bad-address bounces is low, so the lists aren't obviously stale — but Google is calling the mail "unsolicited," which is a content and targeting judgement. Review the copy and the source of these lists.
- **Content.** Gmail error `[IP 12]` is its bulk/unsolicited classifier. Vary templates, cut link count, drop tracking pixels during warmup, and avoid spintax that produces near-identical bodies at scale.
- **Volume per domain.** 4 mailboxes per domain across 90 domains reads as a domain farm. Fewer domains with more legitimate presence outperforms many thin ones.

### Phase 4 — Instrument before scaling (week 1, blocking)

Already built in this change set:

- `bounce_log` is populated (27,473 historical rows backfilled) and writes live via `imap.worker.ts`
- `GET /api/reputation/:orgId/domains/burn` — per-domain state and cause (`domain` vs `shared_ip`)
- `sending-guard.service.ts` — auto-pause at 10% bounce rate, evaluated at IP, domain and mailbox scope
- `scheduleRecurringBlacklistCheck` now registered (was defined but never called; `ip_address.reputationScore` had been stale since 2026-08-07)

Still needed:
- **Google Postmaster Tools** on all 90 domains. This is the single highest-value missing signal — it reports Google's own view of domain and IP reputation, spam rate and authentication, which is exactly the judgement currently invisible to you.
- Alerting on the burn report, not just a dashboard panel.

---

## Critical caveat: Smartlead reports 0% bounce

Sending runs through Smartlead, which hands messages to `revcenter31.smtpinfra.com` over SMTP and marks them sent on the `250 OK`. Gmail's rejection arrives **an average of 4.8 hours later** (measured across 5,471 matched send→bounce pairs, max 5 days) as an asynchronous DSN. Smartlead never observes it.

**Smartlead's bounce rate will read 0% no matter how badly delivery is failing.** Do not use it as a health signal. The DSNs landing in the mailboxes — now parsed into `bounce_log` — are the only accurate source.

---

## Sequencing

```
Phase 0 (now)      pause sending on the burned IP
Phase 1 (week 1)   provision 12-18 IPs, 20-30 mailboxes each, new provider
Phase 4 (week 1)   Google Postmaster Tools + alerting   [blocking for Phase 2]
Phase 2 (wks 1-6)  staggered warmup, bounce-gated step increases
Phase 3 (parallel) list and content review
Phase 5 (week 7+)  resume cold volume, one cohort at a time
```

Realistic time to healthy cold-send volume: **6–8 weeks.** There is no shortcut — the previous attempt's failure was precisely the attempt to skip this.
