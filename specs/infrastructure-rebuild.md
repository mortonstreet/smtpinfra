# Infrastructure rebuild — DNS topology, nameserver naming, glue

**Written:** 2026-09-17
**Status:** design
**Premise:** the IP is burned and the estate is being rebuilt. Rebuilding the
same topology rebuilds the same problem.

---

## The naming convention is a real problem, and it is worse than redundancy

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

### 3. The estate is trivially enumerable, and self-identifying

This is the one that bears on deliverability.

One DNS lookup on *any* single domain reveals nameservers shared by all 90. The
reverse mapping is not hard to do and is exactly what reputation vendors,
passive-DNS services and large receivers do routinely. The result is that
`mrtnstrt.co`, `m0rtonstreet.net`, `morton-os.xyz` and 87 others are one
provable cluster — so a complaint against any one of them is evidence against
all of them.

And the nameserver hostname announces what the cluster is for. `smtpinfra` in
the NS record is a label saying "bulk sending infrastructure" attached to every
domain in the estate.

**The practical consequence: rotating domains cannot work under this topology.**
A fresh domain delegated to the same nameservers joins the same cluster on its
first DNS lookup, before it has sent a single message.

This is not the primary cause of the Gmail block — that remains 360 unwarmed
mailboxes ramping instantly on a new IP. But it is why the damage generalised
across all 90 domains instead of staying with the ones actually sending, and it
is why the current estate cannot be salvaged by swapping domains.

### An aside on the A records

Every domain's `A` record points at the mail server. Nothing needs that — cold
outbound does not require the domain to resolve to anything — and it adds a
fourth shared-infrastructure signal plus an HTTP surface on the mail box. A
domain with no website at all is a weaker signal than 90 domains whose website
is provably the same machine that sends their mail.

---

## Target topology

Three principles: **DNS is not mail**, **no shared identifier spans the whole
estate**, and **nothing in a hostname says what the machine is for**.

```
                 registrar (Porkbun)
                         │
          ┌──────────────┼──────────────┐
      pool A NS      pool B NS      pool C NS       ← 3 independent NS pairs
    (2 hosts, 2 IPs, different providers/regions)
          │              │              │
      30 domains     30 domains     30 domains      ← no pool spans the estate
          │              │              │
          └──────────────┼──────────────┘
                   MX per domain
                         │
              ┌──────────┴──────────┐
          mail-1 (≤50 mbx)     mail-2 (≤50 mbx)     ← separate from DNS entirely
```

### DNS layer

- **Three nameserver pairs**, each a pair of small DNS-only VPS. These are
  cheap — they serve a few thousand queries a day and need no mail stack.
- **Each pair on two different IPs**, ideally different providers and regions.
  Real redundancy, and it satisfies registry diversity checks.
- **Domains split across the three pools**, so no single NS pair identifies the
  whole estate. Thirty domains sharing nameservers is ordinary hosting; ninety
  is a farm.
- **DNS servers never send mail.** Rotating a burned mail IP then becomes
  changing one `MX` and one `A` record — no nameserver moves, no glue changes,
  no registrar involvement, and no outage window. This single change removes
  most of the risk from every future rotation.

### Nameserver naming

The current scheme fails on two counts: it names the vendor, and it describes
the function.

**Do not use:** `ns1.revcenter31.smtpinfra.com` — vendor-identifying, and
`smtpinfra` states the purpose.

**Use instead:** a neutral registrable domain per pool, unrelated to the
platform, the client, or mail. Nameservers are boring infrastructure and should
look like it:

```
pool A   ns1.<neutral-a>.net    ns2.<neutral-a>.net
pool B   ns1.<neutral-b>.net    ns2.<neutral-b>.net
pool C   ns1.<neutral-c>.net    ns2.<neutral-c>.net
```

Three ordinary domains, registered separately, each serving one pool. Avoid
`mail`, `smtp`, `mta`, `send`, `outbound`, `infra` and the client's brand in
those names.

The alternative — vanity nameservers on each client's own domain
(`ns1.usemortonstreet.com`) — looks the most legitimate but is operationally
much heavier: it needs glue at the registrar for **every** domain, and a glue
update on every IP change. Worth it for a small number of flagship domains, not
for 90.

### Glue records

Glue is only required when a nameserver's hostname sits **inside a zone it is
itself authoritative for**. That is the whole reason to put nameservers on their
own neutral domains: glue is then needed for **three domains**, not ninety, and
never changes again unless a pool's IP changes.

Concretely:

- `<neutral-a>.net` at the registrar: glue for `ns1`/`ns2` → pool A's two IPs.
  Set once.
- The 90 sending domains: plain `NS` records pointing at
  `ns1.<neutral-a>.net`. No glue, because the nameserver resolves through its
  own domain.

`ensureGlueRecord`, `createGlueRecord` and `updateGlueRecord` already exist in
the Porkbun integration and cover this.

### Mail layer

- Two mail servers, **≤50 mailboxes and ≤8 domains each**, matching the
  rotation constraints already enforced in `rotation.service`.
- `MX` per domain points at the mail host serving it — `mx.<neutral-a>.net`
  style, not a hostname naming the platform.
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
1  STAND UP DNS      3 NS pairs on 6 hosts, PowerDNS, no mail stack.
                     Register the 3 neutral domains, set their glue.
2  MIRROR ZONES      Load all 90 zones onto the new pools. They serve
                     identical answers to the current nameservers, so this is
                     verifiable before anything is delegated: query the new
                     hosts directly and diff against the live answers.
3  DELEGATE          Porkbun updateNameservers, in batches of ~10, pool by
                     pool. Rollback is the previous NS list. The old server is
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

- **How many NS pools.** Three is a reasonable default for 90 domains. Fewer
  concentrates the fingerprint; more costs hosts for little gain.
- **Neutral domain names.** Needs three registrable domains that read as
  generic infrastructure and carry no brand or function signal.
- **Provider spread for DNS.** Same provider for all six hosts is simpler and
  still fixes the fingerprint and the coupling; two providers additionally
  survives a provider-level outage.
- **Whether to keep 90 domains at all.** Unresolved from the earlier audit:
  245 active mailboxes send 9.3 messages a day each against a 30–50 ceiling.
  The estate is roughly four times larger than the volume needs, and a smaller
  estate is both cheaper to rebuild and a weaker cluster signal.
