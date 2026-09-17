# Infrastructure rebuild — DNS topology, nameserver naming, glue

**Written:** 2026-09-17
**Status:** implemented — see [migration-runbook.md](migration-runbook.md) for
the commands. This document is the *why*; the runbook is the *how*.
**Premise:** the IP is burned and the estate is being rebuilt. Rebuilding the
same topology rebuilds the same problem.

---

## What is actually wrong with the current naming

**[verified 2026-09-17]** Every one of the 90 domains resolves like this:

```
A   → 46.224.61.102
MX  → revcenter31.smtpinfra.com
NS  → ns1.revcenter31.smtpinfra.com, ns2.revcenter31.smtpinfra.com
        ns1 → 46.224.61.102
        ns2 → 46.224.61.102      ← same IP
```

Four independent DNS surfaces, all pointing at **one IP**, through **one
hostname**, and that hostname contains the string `smtpinfra`.

Three distinct faults, in increasing order of how much they matter:

### 1. No nameserver redundancy

`ns1` and `ns2` are the same machine. If it goes down, all 90 domains stop
resolving. Two NS records on one IP is the form of redundancy without any of the
substance, and several TLD registries check for address diversity.

### 2. DNS and mail are the same box

This is what makes rotation dangerous today: the server that sends the mail is
also the authoritative nameserver for every domain, so deprovisioning it takes
the domains off the internet rather than just stopping mail.

It also couples the two failure domains. A mail server under load, or
firewalled, or being rebuilt, is a nameserver doing the same thing.

### 3. The nameserver name is tied to a mail server

`ns1.revcenter31.smtpinfra.com` scopes the nameserver's identity to one
sending host. Replace that host and the nameservers have to be renamed and all
90 domains re-delegated — which is why rotation is currently a registrar
migration rather than a DNS edit.

**An earlier draft of this document argued that 90 domains sharing nameservers
was itself a domain-farm signal. That was overstated** — every mail provider
works that way, and Google Workspace domains all delegate to Google's
nameservers without anyone reading it as a farm. The shared-infrastructure
signal that does matter is narrower: `A`, `MX` and `NS` all resolving to the
single IP that sends the mail.

### An aside on the A records

Every domain's `A` record points at the mail server. Nothing needs that — cold
outbound does not require the domain to resolve to anything — and it puts an
HTTP surface on the mail box while tying one more record to the sending IP.

---

## Target topology

Two principles: **DNS is not mail**, and **nothing is named after a machine
that can be replaced**.

```
                 smtpinfra.com  (Cloudflare)
                   │                    │
            A ns1.smtpinfra.com   A ns2.smtpinfra.com
                   │                    │
              DNS host A           DNS host B         ← PowerDNS only, 2 IPs,
             (location 1)         (location 2)          2 locations, no mail

                   all 90 domains delegate here
                             │
                       MX per domain
                             │
                  ┌──────────┴──────────┐
              mail-1 (≤50 mbx)     mail-2 (≤50 mbx)   ← separate from DNS
```

### DNS layer

- **One nameserver pair to start**, on two small DNS-only VPS. These are cheap
  — they serve a few thousand queries a day and need no mail stack. More pairs
  can be added later if query volume or blast radius justifies it, but the
  fingerprint argument for splitting was overstated and is not a reason on its
  own.
- **The pair on two different IPs**, in different locations. Real redundancy,
  and several TLD registries check address diversity.
- **DNS servers never send mail.** Rotating a burned mail IP then becomes
  changing one `MX` and one `A` record — no nameserver moves, no glue changes,
  no registrar involvement, and no outage window. This single change removes
  most of the risk from every future rotation.

### Nameserver naming

Nameservers belong on `smtpinfra.com` — the platform's own domain. It is
business-critical, so it will never lapse, and it is on Cloudflare, which is a
far more reliable resolution path than a self-hosted pair. Parking nameservers
on an unused side domain would trade that stability for nothing.

**Correcting an earlier claim in this document:** "90 domains share
nameservers" is not by itself a domain-farm signal. Every mail provider works
that way — Google Workspace domains all delegate to Google's nameservers, and
nobody reads that as a farm. That part was overstated.

The three real faults are narrower, and all are in the *current* naming rather
than the domain it sits under:

1. `ns1` and `ns2` resolve to the **same IP** — no redundancy.
2. That IP is the **mail server**, so DNS shares a failure domain and a
   reputation with sending.
3. The hostname is scoped to a **specific mail server**:
   `ns1.revcenter31.smtpinfra.com`. The nameserver's identity is tied to a box
   that can burn, so replacing that box means renaming the nameservers and
   re-delegating all 90 domains.

**Use instead** platform-level names, not server-scoped ones:

```
ns1.smtpinfra.com  →  DNS host A   (location 1)
ns2.smtpinfra.com  →  DNS host B   (location 2)
```

Both hostnames are currently unused. Because they are scoped to the platform
rather than to `revcenter31`, replacing a mail server never touches them again.

### Glue records

Glue is only required when a nameserver's hostname sits **inside a zone it is
itself authoritative for**. `ns1.smtpinfra.com` does not: `smtpinfra.com` is
served by Cloudflare, which is not one of these hosts.

So **no glue records are needed at all**:

- `ns1`/`ns2.smtpinfra.com` get ordinary `A` records in Cloudflare pointing at
  the two DNS hosts.
- The 90 sending domains get plain `NS` records pointing at those hostnames.
  A resolver finds them through Cloudflare, which is a more reliable path than
  glue pointing at self-hosted machines.

This is simpler than the earlier draft of this document, which called for glue
on separate neutral domains. `ensureGlueRecord` and friends remain in the
Porkbun integration but are not needed for this topology.

### Mail layer

- Two mail servers, **≤50 mailboxes and ≤8 domains each**, matching the
  rotation constraints already enforced in `rotation.service`.
- `MX` per domain points at the mail host serving it, named at the platform
  level (`mx1.smtpinfra.com`) rather than after a specific box, so replacing
  that box is an `A`-record change rather than an MX change across 90 domains.
- **No `A` record on sending domains** unless the domain has a real landing
  page. If it does, that page should not be on the mail server.
- PTR per mail IP, forward-confirmed. `changeDnsPtr` already exists.

---

## What this changes about rotation

Under the current topology a rotation is a 90-domain nameserver migration with
an outage window and no clean rollback.

Under the target topology it is:

1. provision a new mail server
2. preflight it
3. update `MX` (and `A`, if present) for the affected domains in PowerDNS
4. repoint the Smartlead accounts
5. drain, then retire the old mail server

**No nameserver changes. No glue changes. No registrar involvement.** DNS keeps
serving throughout from machines that were never part of the problem, and
rollback is a second `MX` edit.

That is the difference between a rotation being a project and a rotation being a
routine operation — which matters, because on a burned IP the first rotation is
rarely the last.

---

## Migration sequence

The order is chosen so that nothing is destroyed until its replacement is
serving, and so the riskiest step happens while the old estate still works.

```
1  STAND UP DNS      One NS pair on 2 hosts, PowerDNS, no mail stack, two
                     locations. Add A records for ns1/ns2.smtpinfra.com in
                     Cloudflare. No glue needed.
                     DONE: ns1 168.119.56.69 (fsn1), ns2 167.233.156.150
                     (nbg1). Both verified: port 25 closed, recursion
                     REFUSED, PTR forward-confirmed.
2  MIRROR ZONES      Load all 90 zones onto the new pair. They serve
                     identical answers to the current nameservers, so this is
                     verifiable before anything is delegated: query the new
                     hosts directly and diff against the live answers.
3  DELEGATE          Porkbun updateNameservers, in batches of ~10. Rollback is
                     the previous NS list. The old server is
                     still authoritative and still serving throughout.
4  VERIFY            Every domain resolves from the new pools. SPF, DKIM
                     (chunked correctly), DMARC and MX all intact — reuse
                     verifyPublishedDkim and the deliverability audit.
5  PROVISION MAIL    2 mail servers, bootstrap, preflight gate.
6  CUT MAIL OVER     MX per domain to the new mail hosts. DNS untouched.
7  REPOINT           Smartlead smtp_host/imap_host, preserving warmup.
8  DRAIN + RETIRE    Old server keeps inbound 7 days, then deleted. It is by
                     then serving neither DNS nor mail.
```

Step 2 is the one that makes this safe: the new DNS is proven correct by
comparison against production answers, while production is still live.

---

## Open decisions

- **Provider spread for DNS.** Both hosts on Hetzner is simpler and already
  fixes the coupling and the redundancy. A second provider additionally
  survives a provider-level outage, at the cost of another integration path.
- **Whether to add a second NS pair later.** Only worth it if query volume or
  blast radius justifies it — not for fingerprint reasons.
- **Whether to keep 90 domains at all.** Unresolved from the earlier audit:
  245 active mailboxes send 9.3 messages a day each against a 30–50 ceiling.
  The estate is roughly four times larger than the volume needs, and a smaller
  estate is both cheaper to rebuild and a weaker cluster signal.

  Now quantified. The **domain** cap is what sets the server count, not the
  mailbox cap: 90 domains at 8 per IP needs 12 servers, while 360 mailboxes at
  50 per IP needs only 8. At EUR 13.49 for the cheapest type this account can
  build, that is **EUR 161.88/mo**, and every 8 domains removed saves EUR 13.49.
  `pnpm cli:rotate propose` prints this. Decide before step 5 — it is the last
  moment the choice is free.
