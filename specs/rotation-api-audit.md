# Rotation API audit — can the whole thing run from one approval button?

**Written:** 2026-09-17
**Verdict:** **Yes.** Every step is reachable by API. One credential row is
missing and four functions need writing. Nothing requires a manual console.

All findings below were verified against the live APIs on 2026-09-17, not read
from documentation.

---

## Capability matrix

| Step | Provider | Needed call | Status |
|---|---|---|---|
| Provision new servers | Hetzner | `createServer` | **have** |
| Firewall (25/587/993/22) | Hetzner | `createMailFirewall`, `ensureMailFirewall`, `applyFirewallToServer` | **have** |
| Set PTR / reverse DNS | Hetzner | `changeDnsPtr` | **have** |
| Wait for provisioning | Hetzner | `waitForActions`, `getAction` | **have** |
| Destroy old server | Hetzner | `deleteServer` | **have** |
| Install Postfix/Dovecot/OpenDKIM | — | `mail-server-bootstrap` over SSH | **have** |
| Create DNS zone on new host | PowerDNS | `createZone`, `patchRecords` | **have** |
| Generate + publish DKIM | — | `dns-provision` (chunking now correct) | **have** |
| Verify DKIM actually resolves | — | `verifyPublishedDkim` | **have** |
| Point nameservers at new host | Porkbun | `updateNameservers` | **have** |
| Glue records for ns1/ns2 | Porkbun | `ensureGlueRecord`, `updateGlueRecord` | **have** |
| Repoint mailboxes | Smartlead | `POST /email-accounts/save` with `id` | **have** |
| Create mailboxes on server | — | `provision.service` | **have** |
| Pause/resume warmup | Smartlead | `enableWarmup`, `pauseWarmup` | **have** |

### Verified against the live APIs

**Porkbun — all 90 domains are fully controllable.**

```
our domains                      : 90
controllable via Porkbun API     : 90
NOT at porkbun                   : 0
apiAccess                        : {"true": 90}
status                           : {"ACTIVE": 90}
blocked from API NS change       : 0
```

`securityLock: true` on all 90 is the registrar **transfer** lock. It does not
block nameserver changes. No per-domain enablement work is required.

**Smartlead — the 245 accounts can be repointed in place.**

```
accounts                 : 245
fields present           : id, smtp_host, smtp_port, imap_host, imap_port, password
smtp_host distribution   : {"revcenter31.smtpinfra.com": 245}
```

This is the most important finding in the audit. `POST /email-accounts/save`
accepts an `id` and updates the existing account, so a rotation **does not need
to delete and recreate mailboxes in Smartlead**. Updating `smtp_host` and
`imap_host` on the existing 245 preserves:

- the account IDs, so campaign assignments stay intact
- accumulated warmup history — recreating resets it to zero
- reply and unibox threading that keys off the account

Delete-and-recreate would throw all of that away and start every mailbox's
warmup from nothing on the same day, which is precisely the mistake that burned
the current IP.

**Watch the field asymmetry:** the API *returns* `username` but *accepts*
`user_name`. `upsertEmailAccount` already handles this; anything new must too.

**Hetzner — every primitive is present**, and `infrastructure.service` already
resolves a Hetzner provider at lines 1472 and 1511.

---

## The four gaps

### 1. No Hetzner credential row **[blocker]**

`infrastructure_provider` holds exactly one row — `porkbun`. The Hetzner token
exists in `backend/.env` and in Railway, but the *application* cannot reach it:
`resolveActiveProvider(organizationId, 'hetzner')` returns nothing.

This is a one-row fix, not a build. Register the token through the same path
Porkbun used, and every Hetzner call becomes available to the app.

### 2. No Smartlead "repoint" helper

`upsertEmailAccount` can do it but is shaped for provisioning a brand-new
mailbox. Needs a thin `repointEmailAccount(apiKey, accountId, { smtpHost,
imapHost, port })` that changes only the host fields and leaves warmup, daily
limits and the rest untouched.

### 3. No orchestrator

The steps exist as isolated functions. Nothing sequences them, tracks progress,
resumes after a failure, or knows how to roll back.

### 4. No rollback path

If nameservers move and the new server is wrong, mail stops. Rollback is
`updateNameservers` back to the old host — which only works if the **old server
still exists**. This is why the old server must not be deleted until the drain
window closes.

---

## The orchestrator

### `RotationPlan` — a durable state machine

One row per rotation, one row per step. Every step records started/finished,
inputs, outputs, and error. The run is **resumable**: re-invoking picks up at
the first incomplete step rather than repeating work. This matters because
DNS propagation makes the whole run span hours.

```
proposed → approved → provisioning → bootstrapping → verifying
         → dns_cutover → repointing → draining → warming → complete
                              ↓ (any step)
                           failed → rolling_back → rolled_back
```

### Step sequence

```
 1  PROVISION    Hetzner createServer ×2, createMailFirewall, changeDnsPtr
                 wait for actions, record server rows
 2  BOOTSTRAP    mail-server-bootstrap over SSH: Postfix, Dovecot, OpenDKIM,
                 rspamd, fail2ban, with the pacing/hygiene settings already in
                 provisioning
 3  PREFLIGHT    HARD GATE — nothing below runs unless all pass:
                   · PTR forward-confirms on both hosts
                   · port 25 egress works from the new server
                   · TLS cert valid, banner correct, VRFY disabled
                   · relay denied for unauthenticated senders
                   · Dovecot auth works for a test mailbox
 4  SPLIT        assign domains: ≤50 mailboxes and ≤8 domains per IP, a
                 domain's mailboxes never split across servers
 5  MAILBOXES    provision.service creates the mailboxes on the new servers
                 with the SAME credentials, so Smartlead only needs a host change
 6  DNS          per domain: PowerDNS zone, records, DKIM generated + published
                 + verifyPublishedDkim against authoritative NS
 7  CUTOVER      Porkbun ensureGlueRecord then updateNameservers, in batches,
                 pausing between batches to confirm propagation
 8  REPOINT      Smartlead: update smtp_host/imap_host on each account by id.
                 Warmup and campaign assignment untouched.
 9  DRAIN        old server keeps accepting inbound 7 days; outbound stops now
10  WARM         each IP starts at 5 sends/mailbox/day, weekly steps, gated on
                 that IP's own bounce rate staying under 2%
11  RETIRE       Hetzner deleteServer on the old host — only after the drain
                 window AND 7 days of the new IPs holding under 2%
```

### Guardrails

- `maxMailboxesPerIp = 50`, `maxDomainsPerIp = 8`, enforced at step 4. A split
  that would exceed either fails the plan rather than silently packing.
- Step 3 is a **hard gate**. Most of the damage a bad rotation can do happens
  after nameservers move; everything checkable is checked before that.
- **DNS cutover is batched**, not all 90 at once, so a mistake costs one batch.
- **Approval is required** to leave `proposed`, and again before `RETIRE`.
- **One rotation per 30 days.** Without this it becomes a treadmill: burn,
  rotate, burn, rotate, each time on an unwarmed IP, never accumulating
  reputation.

### Logging

Every step writes to `provisioning_job` (the table already exists) with its
request, response and duration, so a run is auditable after the fact and the UI
can show live progress rather than a spinner.

---

## Honest constraints

**Automating this does not make it safe.** The protocol moves 90 domains and
245 mailboxes onto new IPs in an afternoon; the reputation those IPs need takes
four to six weeks to build. The single most likely failure is doing this
correctly and then ramping the same way as before — the current estate burned a
fresh IP in **five days** that way.

**Hetzner is a poor choice for the cold-send path.** Its ranges carry heavy bulk
association and many receivers pre-penalise them. The protocol should be built
provider-agnostic; the same primitives exist for Vultr, Contabo and OVH, all of
which are already integrated.

**A rotation is worth doing only after the inputs are fixed.** Postmaster Tools,
`List-Unsubscribe` in Smartlead, and cutting the estate to the 60–80 mailboxes
the volume actually needs. Rotating first spends a clean IP on unchanged
behaviour.

---

## Build order

1. Register the Hetzner credential row — unblocks everything, one row.
2. `repointEmailAccount` in the Smartlead integration + a test.
3. `RotationPlan` schema and the step runner, resumable, writing to
   `provisioning_job`.
4. Steps 1–3 (provision, bootstrap, preflight) — safe to exercise end to end
   because nothing before step 7 touches live DNS or live mail.
5. Steps 4–8 behind the approval gate.
6. Warmup gating and retirement.

Steps 1–4 are independently useful: they give a tested "spin up a verified mail
server" button whether or not a rotation ever runs.
