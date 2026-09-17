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

## 2. Smartlead sync is partially stalled **[verified]**

- The API works: `listAllEmailAccounts` returns **245 accounts in 2.5s**.
- **245 of 360 inboxes match. 115 do not exist in Smartlead at all** — they are
  provisioned here and are not sending from there.
- Only **176 of 360** inboxes have any `stats.smartlead` state, so the sync
  writes for fewer inboxes than it matches. The gap between 245 matched and 176
  written is the bug.
- The UI's "Last updated Never" reads a field the sync never populates, which is
  a separate display bug from the sync gap.

Start at `syncSmartleadMailboxData` in `smartlead-sync.service.ts` and log per
inbox where the write is skipped or throws. Then reconcile the 115 — either
register them in Smartlead or mark them inactive so they stop counting as
capacity.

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
