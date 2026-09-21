# Deliverability & internal tooling backlog

**Written:** 2026-09-17
**Status:** open items, in priority order

Everything here was scoped against live production data. Items marked
**[verified]** have a measured number behind them.

---

## 1. Blacklist appeals — do not build the agent yet

The requested autonomous appeal agent has nothing to appeal.

**[verified 2026-09-16]** `46.224.61.102` is on **zero** blocklists — Spamhaus
ZEN, Barracuda, SpamCop and SORBS all return not-listed. `sleadtrack.com` is
clean on SURBL, Spamhaus DBL and URIBL. The RBL monitor's 45-49 sources agree.

96% of rejections are Gmail code `12` — Gmail's *internal* reputation score.
There is **no appeal form, delisting endpoint or support queue** for it. The
only inputs are spam-complaint rate and engagement, both of which move only
after sending behaviour changes. An appeal agent would have no site to visit.

Two further reasons to hold:

- Most blocklists' terms prohibit automated submissions, and Spamhaus in
  particular blocks and penalises scripted delisting attempts.
- With a real 34% rejection rate, an appeal asserting the IP is not sending
  unsolicited mail would be false. Appeals are worth filing *after* the
  underlying behaviour is fixed, not instead of fixing it.

**Build instead, in this order:**

1. **Google Postmaster Tools** on all 90 domains. This is the only channel that
   reports Gmail's own view of spam rate, and it is not set up
   (**[verified]** no `google-site-verification` TXT on any domain).
2. An RBL-listing *watcher* that opens a tracked task with the right delisting
   URL and a prefilled template when a listing actually appears. Human submits.
   Worth building — it just has no work today.
3. Revisit automation only once something is genuinely listed and the sending
   behaviour behind it is fixed.

---

## 2. Smartlead audit — completed 2026-09-17 **[verified]**

The API is healthy: `listAllEmailAccounts` returns **245 accounts in 2.5s**,
pagination is correct (100+100+45), and Smartlead reports **0 SMTP failures,
0 IMAP failures** across all 245.

**Finding A — 115 orphaned mailboxes.** 245 of 360 inboxes exist in Smartlead;
115 do not. The decisive detail is *when they stopped*:

- All **245** connected mailboxes sent **today**.
- All **115** orphans stopped between **Aug 13 and Sep 9**, clustered on
  Aug 13 (12), Aug 14 (23), Aug 20 (12), Aug 23 (30), Aug 31 (35).

That is the same window the bounce rate climbed from 8% to 22%. They were shed
from Smartlead as they began failing. **Real sending capacity is 245, not 360**,
and the dashboard's "360 healthy" is wrong. Retire them or re-register them —
they currently only inflate the count.

**Finding B — the sync write gap.** 127 inboxes are in Smartlead but carry no
`stats.smartlead` state. `getSmartleadSyncGroups` correctly produces two groups
(org-level and the Morton Street client), and all 360 inboxes belong to that
client, so the client-scoped group should cover them. The org-level group
targets **zero** inboxes, because `getTargetInboxes` with a null `clientId`
excludes every inbox whose client has its own key — correct behaviour, but it
means the org-level run is pure overhead.

The 176-written / 245-matched gap is consistent with the client-scoped run
dying partway: it loops all 360 targets sequentially, doing per-inbox DB writes
and issue upserts, with no batching or resume. Fix by batching the writes and
making the run resumable, then verifying it completes for all 245.

**Finding C — the UI.** "Last updated Never" reads a field the sync never
populates. Separate display bug from B.

## 3. "Refresh inbox data" does nothing visible

Manual refresh sets a Redis skip key that suppresses the next automatic sync
(`shouldSkipAutoSmartleadSync`). If the manual run then writes nothing, the user
gets no feedback *and* the next scheduled run is suppressed. Needs a visible
run state and an error surface.

## 4. Internal tool redundancy

Not yet audited. Known overlaps worth collapsing:

- `smartlead-sync.service` and `mailbox-reconciliation.service` both reconcile
  mailboxes against Smartlead.
- `blacklist.service` and `rbl-monitor.service` both do listing checks.
- `reply-classification.service` has **zero callers** and no bounce category —
  the bounce classifier superseded it. Delete or fold in.
- `logBounce` in `log.service` had zero callers before the bounce pipeline; the
  lead-activity `logBounced` still has none.
- Server actions (Test SMTP / Test Provisioning / Repair) each re-run
  overlapping probes. One health-check pipeline with cached sub-results would
  cut the runtime substantially.

## 4b. Reputation section is showing stale, wrong domain data **[verified]**

`domain_health` has not been written since **2026-08-31** — 17 days stale — and
the newest row per domain records `dkim.valid = true` for all 90, which was
false at the time: every key was truncated. The reputation section is therefore
reporting healthy authentication that did not exist.

The 6-hourly `CHECK_ALL_DOMAIN_DNS` sweep merged in PR #1 fixes this once
deployed: it re-verifies with `createPublicKey` rather than a `v=DKIM1` prefix
match. Confirm `domain_health.checkedAt` starts advancing after the deploy.

## 5. Server page shows a stale, misleading warning **[verified]**

The Servers page shows *"backend SMTP is not reachable: Connection timeout"* and
"Last Checked 9/1/2026". That check runs **from Railway, which blocks outbound
25/465/587** — it is a false negative, and the server is demonstrably sending
~2,000 messages a day. The warning should either run the SSH-side probe (which
`server.service` already supports as a fallback) or be labelled as
"unverifiable from this host" rather than presented as a fault.

## 6. Still open from the deliverability audit

- `List-Unsubscribe` is implemented but only applies to mail sent through this
  platform's own SMTP path. **Smartlead composes the actual campaign mail**, so
  the header has to be added in Smartlead's settings too, or it will not appear
  on the mail that matters.
- DKIM for the 4 Porkbun-delegated domains
  (`getmortonstreetdealflow.com`, `revcentersmb.com`, `usemortonai.com`,
  `usemortonstreetgtm.com`) — **[verified]** they have SPF/DMARC/MX at Porkbun
  but no DKIM record, and sent 3,933 messages in 30 days without one.
- The IP migration itself (`specs/ip-migration-plan.md`). Nothing above changes
  the fact that the IP is burned and 360 unwarmed mailboxes on one IP is the
  root cause.
