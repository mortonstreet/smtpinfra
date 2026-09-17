# IP rotation protocol

**Written:** 2026-09-17
**Status:** design — nothing built yet
**Answers:** are the domains burned, would rotating providers/IPs fix it, and can
rotation be made deterministic and automatic

---

## The three questions, answered from production data

### 1. Are the domains burned? **No.**

**[verified]** Across 75 domains with volume on `46.224.61.102`, over 7 days:

| | |
|---|---|
| Mean rejection rate | 34.7% |
| Spread (stddev) | **3.7** |
| Worst domain vs its IP peers | **1.1×** (`mortonstreetcapital.com`, 39% vs 34.7%) |

That uniformity is the signature of an **IP** verdict. A genuinely burned domain
shows up as an outlier several times its peers; not one domain here does.

The tail: 741 rejections (3.5%) cite Gmail code `19` — "very low reputation of
the sending **domain**". So a small amount of domain damage exists, but 96% is
code `12`, the IP. **The domains are salvageable. The IP is not.**

### 2. Would moving to a new inbox provider fix it?

Depends which of three things is meant:

| Move | Effect |
|---|---|
| New domains, same IP | **No effect.** Reproduces the failure exactly — the IP is what Gmail names in the rejection. |
| Same domains, new self-hosted IPs | **Partial, and temporary without warmup.** Clears the IP verdict but a new IP starts at zero reputation. Their own history proves the failure mode: server built Aug 7, 360 mailboxes Aug 9, 3,600/day immediately, Gmail blocking by Aug 14. **Five days.** |
| Mailboxes on Google Workspace / Microsoft 365 | **Strongest option.** You inherit Google's and Microsoft's own IP reputation instead of spending 4–6 weeks building your own, and both are classified as verified business senders. This is the current recommendation for cold outreach. |

The hybrid pattern — self-host mailboxes, relay outbound through an established
SMTP service — is worth knowing about but **does not apply here**: Postmark
prohibits cold outreach outright, and SES suspends accounts on the
bounce/complaint rates this estate currently produces. That path is for
transactional mail.

### 3. Would splitting across multiple IPs help? **Yes — but as blast-radius control, not a cure.**

One IP for 360 mailboxes means one verdict takes the whole estate down, which is
exactly what happened. Splitting gives you:

- a failure that costs ~50 mailboxes instead of 360
- independent cohorts, so one IP can be ramped while another holds
- an A/B signal: if one IP degrades and its siblings do not, the cause is that
  IP's behaviour, not content or list

**It does not help if all the IPs are ramped the same way at the same time.**
Three unwarmed IPs sharing one bad pattern burn simultaneously.

---

## The sizing that actually matters

The proposed rule was "no more than 50–100 inboxes per IP." **50 is the right
number**, and the estate is oversized regardless:

**[verified]** 245 active mailboxes sent 68,265 messages in 30 days —
**9.3 sends per mailbox per day**, against a safe ceiling of 30–50.

So: **four times more mailboxes than the volume needs.** 360 mailboxes at
~2,000 sends/day is a thin, suspicious pattern — lots of identities, each barely
used, which is itself a spam signal. Fewer, better-warmed mailboxes sending
closer to their ceiling is both healthier and cheaper.

Target shape for current volume:

| | Now | Target |
|---|---|---|
| Sends/day | ~2,000 | ~2,000 |
| Mailboxes | 360 | **60–80** |
| Mailboxes per IP | 360 | **≤50** |
| IPs | 1 | **2** |
| Sends/mailbox/day | 9.3 | 25–35 |

Two IPs, not the 7–8 that 360 mailboxes would require — because the mailbox
count should come down, not the IP count up.

---

## The rotation protocol

Every primitive already exists. **[verified]** in the codebase:

- Hetzner: `createServer`, `deleteServer`, `changeDnsPtr`, `createMailFirewall`,
  `waitForActions`
- Porkbun: `updateNameservers`, `getNameservers`, `ensureGlueRecord`,
  `createGlueRecord`, `updateGlueRecord`
- PowerDNS: `createZone`, `patchRecords`, plus the now-correct DKIM chunking
- `mail-server-bootstrap` for Postfix/Dovecot/OpenDKIM/rspamd

### Trigger

A rotation is proposed — never executed — when, for a settled 24h window:

- an IP's rejection rate is ≥ 25%, **and**
- ≥ 60% of the domains on it are failing (so it is an IP verdict, not a domain
  fault — reuse `bounce-attribution`'s `layer === 'ip'` with high confidence),
  **and**
- it has stayed there for 3 consecutive days

The three-day hold matters. A single bad day is usually a list, not an IP.

### Steps

```
 1. PROPOSE    bounce-attribution returns layer=ip, confidence=high, 3 days running
               → open a RotationPlan record, notify, wait for approval
 2. PROVISION  Hetzner createServer ×N (N = ceil(mailboxes / 50))
               createMailFirewall, changeDnsPtr to each host's FQDN
 3. BOOTSTRAP  mail-server-bootstrap: Postfix + Dovecot + OpenDKIM + rspamd
               with the pacing and hygiene settings now in provisioning
 4. VERIFY     before any DNS moves: PTR forward-confirms, banner correct,
               VRFY disabled, TLS cert valid, relay denied, port 25 egress works
 5. SPLIT      assign domains to the new IPs, ≤50 mailboxes and ≤8 domains each,
               keeping each domain's mailboxes together on one IP
 6. DNS        per domain: PowerDNS zone on the new host, DKIM published and
               post-publish verified, then Porkbun updateNameservers + glue
 7. DRAIN      old server keeps accepting inbound for 7 days so in-flight
               replies and DSNs still land; outbound stops immediately
 8. WARM       each new IP starts at 5 sends/mailbox/day, steps weekly,
               gated on that IP's own measured bounce rate staying under 2%
 9. RETIRE     delete the old Hetzner server only after the drain window and
               only once the new IPs have held under 2% for 7 days
```

### Hard guardrails

- **`maxMailboxesPerIp = 50`**, enforced at assignment time. A provisioning run
  that would exceed it fails rather than silently packing.
- **`maxDomainsPerIp = 8`.**
- **No cohort advances its send ceiling while its own bounce rate is ≥ 2%.**
  This is the guardrail whose absence caused the original failure.
- **Rotation is proposed, never auto-executed.** It destroys and rebuilds
  infrastructure and moves nameservers; it needs a human yes.
- **Rotation is rate-limited to once per 30 days per estate.** Without this it
  becomes a treadmill: burn, rotate, burn, rotate, with a fresh unwarmed IP each
  time and no reputation ever accumulating.

### What rotation does not fix

Rotation resets the IP. It does not change why the IP burned. If volume,
content, list quality and warmup discipline stay the same, the new IPs reach the
same place — measured at five days last time.

**Sequence matters: fix the inputs first, then rotate.** Rotating now buys a
fresh IP that gets spent on the same behaviour.

---

## Recommended sequence

1. **Google Postmaster Tools on all 90 domains.** Still the highest-value
   missing instrument — it is Gmail's own view of spam rate, and without it
   every judgement here is inference from DSNs.
2. **Add `List-Unsubscribe` in Smartlead**, not just this platform. Smartlead
   composes the campaign mail; the header shipped here only covers this
   platform's own SMTP path.
3. **Cut the estate to 60–80 mailboxes.** Retire the 115 already orphaned from
   Smartlead — they stopped sending weeks ago and only inflate the count.
4. **Then rotate**, to 2 IPs at ≤50 mailboxes each, with the warmup gate on.
5. **Strongly consider Google Workspace / M365 mailboxes instead of self-hosted
   for the cold path.** It sidesteps IP warmup entirely. Self-hosting is the
   right call for inbound, storage and cost — it is the hard way to do outbound
   reputation.

Sources: [Google sender guidelines](https://support.google.com/mail/answer/81126),
[Postmaster Tools](https://support.google.com/mail/answer/6227174).
