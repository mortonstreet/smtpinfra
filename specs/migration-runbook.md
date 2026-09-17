# Migration runbook

**Written:** 2026-09-17
**Status:** operational
**Premise:** `46.224.61.102` is burned at Gmail. The domains are fine. The
estate is being rebuilt onto new IPs with DNS separated from mail.

Every command is safe to re-run. Nothing destroys anything until the two
gated steps, and both refuse until their preconditions hold.

---

## The shape of it

```
  DNS migration                          Mail rotation
  (this platform's nameservers)          (the burned IP)

  1 provision DNS pair        ──┐
  2 mirror zones                │
  3 delegate                    ├──► 5 provision mail servers
  4 verify                    ──┘    6 cut MX over        [gated]
                                     7 repoint Smartlead
                                     8 drain, warm, retire [gated]
```

Steps 1–4 move *nameservers*. Steps 5–8 move *mail*. They are separate on
purpose: once DNS lives on its own hosts, rotating a burned mail IP is an MX
edit, not a registrar migration.

---

## 1. Provision the nameserver pair

```bash
pnpm cli:provision-dns-pair            # dry run
pnpm cli:provision-dns-pair --apply
```

Picks the cheapest server type Hetzner will actually build in both locations.
Do not hardcode one — see [[hetzner-server-type-availability]]; both the price
list and the availability array are wrong in different ways on this account.

**Then, by hand, in Cloudflare on `smtpinfra.com`:**

```
A   ns1   <ip>    DNS only, not proxied
A   ns2   <ip>    DNS only, not proxied
```

Proxying breaks them: the orange cloud hands out Cloudflare's IPs and does not
carry DNS.

## 2. Mirror the zones

```bash
pnpm cli:dns-mirror register           # record the pair as DNS targets
pnpm cli:dns-mirror mirror --limit=3   # prove it on a sample first
pnpm cli:dns-mirror mirror             # all of them
```

Copies what the live nameservers actually answer, then queries both new hosts
directly and diffs. Nothing is delegated, so a wrong answer costs nothing.

**Gate:** do not continue until `matched == total`.

## 3. Delegate, in batches

```bash
pnpm cli:dns-delegate plan
pnpm cli:dns-delegate run --batch=10 --apply
```

Refuses any domain whose zone is not already correct on the pair. Records the
previous nameservers per domain before changing them — that record is the only
way back.

```bash
pnpm cli:dns-delegate rollback --domain=example.com
```

Wait for the old TTL to expire between batches. The old nameservers keep
serving throughout.

## 4. Verify

```bash
pnpm cli:dns-verify
```

Asks whether the zones are *correct*, not whether they match. Parses each DKIM
key rather than checking a record exists — the estate-wide failure was 90 keys
that resolved fine and could not be parsed.

**Gate:** `healthy == total` before any mail moves.

---

## 5–8. Rotate the mail

```bash
pnpm cli:rotate propose
pnpm cli:rotate create
pnpm cli:rotate status --plan=<id>
pnpm cli:rotate run    --plan=<id>            # runs to the first gate
```

`run` executes provision → bootstrap → preflight → split → mailboxes → dns and
stops at `cutover`. Everything to that point leaves the old server serving, so
the plan can still be abandoned for free.

```bash
pnpm cli:rotate run --plan=<id> --approve=cutover
```

Moves MX. Re-runs preflight first and refuses if it now fails. After this,
`repoint` moves Smartlead and the inbox rows together.

```bash
pnpm cli:rotate run --plan=<id>                 # drain, then warm
pnpm cli:rotate run --plan=<id>                 # once a day, ramps 5→10→20→30
pnpm cli:rotate run --plan=<id> --approve=retire
```

`warm` refuses to raise the ceiling while the estate is bouncing above 2%.
`retire` refuses until the drain window has elapsed **and** no mailbox, domain,
live MX or Smartlead account still points at the old server.

Approvals are per step. Approving `cutover` does not approve `retire`.

---

## What each gate is protecting

| Gate | If you skip it |
|---|---|
| mirror matches | delegating points a domain at nameservers that answer REFUSED — the domain leaves the internet |
| verify healthy | mail moves onto domains whose DKIM does not parse; every message fails auth at every receiver |
| cutover | 90 domains point at a server that may have stopped listening since preflight |
| drain elapsed | replies to already-sent mail are lost — the old MX is still cached in resolvers |
| retire checks | 127 Smartlead accounts with no inbox row here stop sending, silently |

---

## Open decisions

- **Estate size.** 245 active mailboxes send 9.3/day each against a 30/day
  ceiling. The estate is roughly 4x larger than the volume needs. Rebuilding
  90 domains onto 12 servers costs ~EUR 162/mo; rebuilding what the volume
  actually justifies would cost a fraction and is a weaker cluster signal.
  Decide this *before* step 5 — it is the cheapest moment to shrink.
- **Provider spread for DNS.** Both nameservers are on Hetzner. A second
  provider survives a provider-level outage at the cost of another integration.
