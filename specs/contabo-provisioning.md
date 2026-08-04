# Contabo Provisioning Feature Spec

**Module Owner:** This session
**Status:** Unblocked — reverse DNS was restored by Contabo on 2026-08-04 and is
verified working end to end. Feature complete and green against a mock; the one
remaining unknown is the purchase call itself, which has never been executed.
**Dependencies:** servers.md (server inventory, mail bootstrap), settings.md (infrastructure providers)
**Sidebar Section:** Infrastructure

---

## Implementation Status

### Completed
- [x] Contabo added as an infrastructure provider (`hetzner | contabo | cloudflare | porkbun`)
- [x] OAuth2 password-grant client with token caching (`contabo.integration.ts`)
- [x] Four-part credential storage as an encrypted JSON blob (Porkbun precedent)
- [x] Provider verification wired into the Settings "verify" action
- [x] `POST /v1/compute/instances` purchase with the shared mail-stack cloud-init
- [x] SSH secrets resolved to public keys for cloud-init injection
- [x] Asynchronous provisioning via a BullMQ `ProvisioningWorker`
- [x] Instance polling that tolerates `manual_provisioning` / `pending_payment` / `verification_required`
- [x] Reverse DNS (PTR) for IPv4 and IPv6, non-fatal on failure
- [x] Platform DNS publishing, server inventory, and IP reputation registration (shared with Hetzner)
- [x] Deprovision with cancel-at-term-end semantics
- [x] Exhaustive preflight *before* the purchase call
- [x] Post-purchase failures keep the instance and surface reinstall-not-relaunch guidance
- [x] Free retry: `POST .../reinstall/contabo-mail-server` reinstalls the already
      paid-for instance and re-runs the identical pipeline, with a "Reinstall and
      retry (free)" action on the failed job in the wizard
- [x] Launch wizard with a purchase acknowledgement gate
- [x] Local mock Contabo API for testing without spending money
- [x] Reverse DNS **verified by querying DNS**, not by trusting a provider API
      response — added as a `reverse_dns` step in `testServerProvisioning`, so it
      covers Hetzner too
- [x] Post-launch verification in the Contabo wizard, reusing the same
      provider-agnostic checks as Hetzner (SSH, sudo, mailbox scripts,
      mail_health, PowerDNS, reverse DNS)

### Verified against the live API (read-only, 2026-08-04)
- [x] Four-value OAuth2 password grant is required — `client_credentials` is disabled
      on the account ("Client not enabled to retrieve service account")
- [x] IPv6 **is** assigned by default (live instance carries a `/64`)
- [x] `V153` is valid — a live instance reports `productName: "Cloud VPS 4 (2026) (no setup)"`
- [x] `V153` specs confirmed: 4 vCPU, 8192 MB RAM, 102400 MB SSD
- [x] Real Ubuntu 24.04 image is `d64d5c6c-9dda-4e38-8174-0ee282474d8a`
- [x] `GET /v1/firewalls` exists (returns an empty list on a fresh account)
- [x] **Contract periods are 1, 3, 6 and 12 months** per the cntb spec. The web
      documentation claims 1, 12 and 24 — 24 does not exist and 3 and 6 are
      missing there. Another case of the web docs disagreeing with the spec.
- [x] `userData` has no documented size limit in the spec. The mail-stack
      cloud-init is ~27.8 KB raw (~37 KB base64), which is under Hetzner's 32 KB
      cap but **unverified against Contabo** — only a real launch settles it.

### Confirmed API gaps
- [x] **There is no product catalogue endpoint.** `/v1/compute/products` was
      never a real path — I invented it. In Contabo's spec `products` appears
      only as prose and as a `productIds` *filter* on the instance list; there is
      no ProductsApi. So a product ID cannot be validated before purchase. It is
      constrained by the request schema's enum instead, and an invalid one is
      rejected by the purchase call, which costs nothing.

- [x] **The published PTR paths are wrong; the real ones return 500.**
      api.contabo.com documents `/v1/dns/ptr` (singular). That 404s. Contabo's
      own client (`contabo/cntb` v1.7, `openapi/api/openapi.yaml`) uses the
      **plural** form, which does route:

      ```
      GET    /v1/dns/ptrs                 list (needs ?ips= or customerId)
      POST   /v1/dns/ptrs                 create — IPv6 ONLY, body { ip, ptr, ttl }
      GET    /v1/dns/ptrs/{ipAddress}     single record
      PUT    /v1/dns/ptrs/{ipAddress}     edit  — body { ptr }, returns 204
      DELETE /v1/dns/ptrs/{ipAddress}     IPv6 ONLY
      ```

      **The IPv4/IPv6 asymmetry is operationally important.** An IPv4 PTR always
      exists already (Contabo pre-populates `vmdXXXXXX.contaboserver.net`), so it
      can only be *edited* with PUT — create and delete are IPv6-only. IPv6 has
      no default record, so it must be *created* with POST, and `ttl` is
      required with a documented minimum of 14400.

      Every plural path returned 500 "Internal Server Error" for a period —
      including `?ips=` and the single-record form, so it was not a
      missing-parameter problem. **Contabo restored the service on 2026-08-04**
      and it now works; see "Reverse DNS, verified" below.

- [x] `cntb` ships the DNS client but exposes **no `dns`/`ptr` subcommand**, and
      the Terraform provider has had an open rDNS feature request since 2024 —
      so the Go SDK is currently the only programmatic path.

### Reverse DNS, verified (2026-08-04)

Contabo restored the DNS service. Confirmed against live instance `203485857`
(`169.58.123.153` / `2a02:c207:2348:5857::1`), reads first and then writes, with
every value restored to its baseline afterwards:

| Call | Result |
|---|---|
| `GET /v1/dns/ptrs`, `?ips=`, `/{ip}`, `/v1/dns/zones` | 200 (all were 500) |
| `PUT /v1/dns/ptrs/{ipv4}` | 204, confirmed by re-read |
| `POST /v1/dns/ptrs` with an IPv4 | 400 "Please enter a valid IP v6 address" |
| `POST /v1/dns/ptrs` with the IPv6 | 409 "Entry PTR Record is not unique by ip" |
| `PUT /v1/dns/ptrs/{ipv6}` | 204, confirmed by re-read |
| `GET /v1/dns/ptr` (singular) | 404 — still absent, docs still wrong |

**This corrected the spec's IPv6 claim.** It said IPv6 has no default record and
must be created with POST. Contabo pre-populates *both* families with
`vmiXXXXXXX.contaboserver.net`, so POST returns 409 and only PUT works.
`setPtrRecord` now edits first for IPv6 too, keeping create as the fallback for
an IP with no record — previously it spent a guaranteed 409 on every launch.

Still unverified: whether a PTR change **propagates to public DNS** promptly. A
204 is not proof, which is why the `dig -x` gate below is still open.

### Remaining

**Needs one real purchase (~1 month, cheapest product)**
- [ ] `POST /v1/compute/instances` has never been executed. Everything below is
      unverified because of it:
  - [ ] the cloud-init actually booting the mail stack on Contabo's Ubuntu image
  - [ ] `userData` size — ours is ~27.8 KB raw / ~37 KB base64, and Contabo
        documents no limit. Under Hetzner's 32 KB cap, but untested here. If a
        lower undocumented limit exists it only surfaces after purchase.
  - [ ] the real status lifecycle (`manual_provisioning`, `pending_payment`)
  - [ ] reinstall and cancel against a live instance
  - [ ] setup fee and true 1-month price, both only shown at checkout

  Note that the account already carries one instance, bought through the web
  panel rather than by this code: `203485857` / `vmi3485857`, V153 "Cloud VPS 4
  (2026) (no setup)", **region EU** (not the `US-east` default), Ubuntu 24.04,
  running. It is not in server inventory. It is the source of the live
  observations above, and reinstalling it is free — so it may be a cheaper way
  to exercise the cloud-init and `userData` size questions than buying another.

**Config before going live**
- [ ] `PLATFORM_DNS_ZONE` is `smtpinfra.com`, which the dev account cannot
      manage. Point it at a controlled zone (e.g. `goopbob.pro`) or generated
      hostnames will be unresolvable.
- [ ] `PDNS_TARGETS` points at the local dev container. A live launch needs a
      real, SSH-reachable PowerDNS host.

**Nice to have**
- [ ] Gate SMTP cutover on a real `dig -x` check rather than an API 204 —
      PTR propagation is not instant
- [ ] Contabo cloud firewall support (host-level ufw covers it today)

---

## Working on this locally

```bash
docker compose up -d                 # postgres, redis, rbl-monitor, powerdns
pnpm --filter backend mock:contabo   # mock Contabo API on :877
pnpm dev                             # backend :8000, frontend :3000
```

`backend/.env` now always holds the **live** credentials. Mock mode is a
separate, layered override:

```bash
cp backend/.env.mock.example backend/.env.mock   # -> mock
rm backend/.env.mock                             # -> live
```

`.env.mock` is loaded before `.env` by `backend/src/lib/load-env.ts`, and dotenv
never overwrites an already-set key, so its values win and `.env` fills in the
rest. Switching to the mock therefore never overwrites real credentials — which
is exactly how a previous set was lost. Set `ENV_FILE` to use a different
override file.

The default direction is deliberate: a stray `.env.mock` routes you to the mock,
where nothing can be bought. The failure worth engineering against is the
opposite one. Check which you are on — the CLI prints `"isLive": true|false`.

`MOCK_CONTABO_PTR_SUPPORTED=true` on the mock exercises the PTR success path; by
default it reproduces the historical 404/500 behaviour.

Two traps worth knowing, both of which cost time in the original session:

- The backend runs BullMQ workers **in-process**. Stopping `pnpm dev` on Windows
  leaves `tsx` children alive, and their workers keep draining the queue with
  stale env. Check with
  `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*server.ts*' }`
  before starting a new one. Never call the worker body directly in a test while
  the queue is also running — the job executes twice and buys two instances.
- `.husky/pre-commit` runs `pnpm validate`, which runs `next build` into the same
  `.next` the dev server uses. **Stop the frontend before committing** or the
  Turbopack cache corrupts.
- The mock seeds its SSH secret with the ID from `CONTABO_DEFAULT_SSH_KEY_IDS`
  (`439897`), so the default config works with no extra flags. It previously
  seeded `secretId: 1`, which failed every default run with
  `Contabo SSH secret not found: 439897` — an error that reads like a live
  credential problem but was only the mock disagreeing with the env it stands in
  for. Override with `MOCK_CONTABO_SSH_SECRET_ID` if `.env` changes.

---

## A note on Contabo's documentation

`api.contabo.com` has been wrong three separate times during this work:

| Claim | Reality |
|---|---|
| PTR at `/v1/dns/ptr` | it is `/v1/dns/ptrs` (plural) |
| Contract periods 1, 12, 24 | actually 1, 3, 6, 12 — 24 does not exist |
| (implied a product catalogue) | no products endpoint exists at all |
| IPv6 has no default PTR, so POST it | one IS pre-populated; POST 409s, only PUT works |

**Treat [contabo/cntb](https://github.com/contabo/cntb) as the source of truth.**
Its `openapi/api/openapi.yaml` and `openapi/docs/*.md` are generated from the
real spec and have been correct every time the web docs were not — with one
exception, the IPv6 PTR row above, where even `cntb` disagreed with the live API.
Where it matters and it is free to check, prefer a read-only probe over any doc.

---

## Operator CLI

Mirrors the Hetzner `live-*` scripts, but the preflight matters far more here
because the purchase cannot be undone. Both print JSON.

```bash
# Read-only. Reserves nothing, queues nothing, buys nothing. Run until clean.
pnpm --filter backend cli:live-contabo-provision preflight \
  --organization-id <org> [--hostname <fqdn>] [--ssh-key-ids 1,2] \
  [--product-id V153] [--region US-east] [--period 1] [--provision-nameservers]

# BUYS AN INSTANCE. Refuses without --yes-purchase.
pnpm --filter backend cli:live-contabo-provision launch \
  --organization-id <org> --client-id <client> --yes-purchase

pnpm --filter backend cli:live-contabo-provision job      --organization-id <org> --job-id <job>
pnpm --filter backend cli:live-contabo-provision reinstall --organization-id <org> --job-id <job> --yes-data-loss

pnpm --filter backend cli:live-contabo-deprovision status      --hostname <fqdn>
pnpm --filter backend cli:live-contabo-deprovision deprovision --hostname <fqdn> --yes-no-refund
```

Three things about it that are load-bearing:

- **`launch` only enqueues.** The purchase is made by the `ProvisioningWorker`
  inside the backend process, so `pnpm dev` must be running or the job sits
  queued. The script must never call the worker body itself — with the queue also
  running the job executes twice and buys two instances.
- **`preflight` takes no `--hostname` by default** because allocating one *writes*
  a client-iteration reservation. Passing one adds the uniqueness check; omitting
  it keeps the command genuinely side-effect free. It says which it did.
- **It reports whether it is pointed at the live API or the mock.** A green
  preflight against `localhost:877` proves nothing about the Contabo account.

`preflight` still cannot verify `userData` size or the real status lifecycle —
those only surface after the purchase call.

### Key Files
- `backend/src/integrations/contabo.integration.ts` — API client
- `backend/src/services/infrastructure.service.ts` — `checkContaboMailServerPreflight`,
  `provisionContaboMailServer`, `runContaboMailServerProvisioningJob`,
  `deprovisionContaboMailServer`
- `backend/src/queues/provisioning.queue.ts`, `provisioning.worker.ts`
- `backend/cli/live-contabo-provision.ts`, `live-contabo-deprovision.ts`, `shutdown.ts`
- `backend/mocks/contabo-server.mjs` — local mock (`pnpm --filter backend mock:contabo`)
- `shared/types/src/constants/contabo.ts` — products, regions, contract periods
- `frontend/components/servers/LaunchContaboModal.tsx`

---

## Overview

Contabo joins Hetzner as an automated VPS provider for mail servers. The end state is
identical — a booted host running the full Postfix/Dovecot/PowerDNS stack, registered in
server inventory with working PTR and DNS — but Contabo's commercial and API model differ
enough that the flow could not simply mirror the Hetzner one.

---

## Requirements

### 1. Commercial model

Contabo instances are **prepaid for a fixed term** (1, 3, 6 or 12 months) and are **not
refundable**. Cancelling stops billing at the end of the term rather than immediately.
Hetzner, by contrast, bills hourly and deleting a server stops billing at once.

Three consequences, all load-bearing:

**Preflight before purchase** — every check that could fail the provision runs before
`POST /v1/compute/instances`: credential verification, SSH secret resolution, PowerDNS
target availability, hostname uniqueness, and (when dedicated nameservers are requested)
an active Porkbun provider.

**No rollback on failure** — the Hetzner path deletes the server when provisioning fails.
Doing that here would destroy something already paid for. Instead the instance is kept,
its ID recorded on the job, and the error message states that reinstalling is free while
re-launching would be charged again.

**Explicit user consent** — the request schema requires `acknowledgePurchase: true` and the
wizard gates submission on a checkbox stating the term and the no-refund condition.
Deprovision likewise requires `acknowledgeNoRefund: true`.

### 2. Authentication

Contabo uses an OAuth2 password grant rather than a static token, requiring four values:
client ID, client secret, API user, API password. These are stored as a single encrypted
JSON blob in `InfrastructureProvider.encryptedApiKey`, the same approach Porkbun already
uses for its key/secret pair. Access tokens are cached in-process and refreshed 30s early.

Every request also needs a fresh `x-request-id` UUID, and all responses are wrapped in a
`{ "data": [ ... ] }` envelope.

### 3. Asynchronous provisioning

Contabo's instance status enum includes `provisioning`, `manual_provisioning`,
`pending_payment` and `verification_required` — states that can persist for minutes or
hours while an order is reviewed. A synchronous request like the Hetzner one would time
out, so the launch endpoint returns `202` with a queued `ProvisioningJob` and a BullMQ
worker performs the purchase and polling.

Retries are disabled on the queue job (`attempts: 1`) — a retried job would purchase a
second non-refundable instance.

Worker steps, written to `ProvisioningJob.currentStep`:

A retry carries `reinstallInstanceId` on the job input; the worker then calls
`reinstallInstance` in place of `createInstance` and runs everything else
unchanged, so no second instance is ever bought.

```
queued → preflight → creating_contabo_instance → waiting_for_instance
       → configuring_rdns → configuring_nameservers → publishing_platform_dns
       → creating_server_inventory → completed
```

### 4. Firewall

Hetzner applies a cloud firewall through its API and hard-fails if rules are missing.
Contabo's firewall API exists but its rule format is not published, so the Contabo path
relies on the **ufw configuration already present in the shared cloud-init**, which opens
22, 25, 53/tcp+udp, 80, 443, 465, 587 and 993 — the same ports as
`MAIL_SERVER_FIREWALL_RULES`.

### 5. Degraded-but-not-fatal conditions

Because the instance is already paid for by the time these run, the following record
warnings on the job rather than failing it:

- **Missing IPv6** — Hetzner hard-fails without it; Contabo does not always assign a
  routable IPv6, so AAAA records and the IPv6 PTR are skipped instead.
- **PTR failure** — surfaced prominently, since mail will be rejected without it, but not
  worth discarding a paid instance over.

---

## API Changes

### New Endpoints
- `POST /api/infrastructure/:organizationId/provision/contabo-mail-server` — validates,
  queues, returns `202 { job, queued }`. Requires `acknowledgePurchase: true`.
- `POST /api/infrastructure/:organizationId/deprovision/contabo-mail-server` — requires
  `acknowledgeNoRefund: true`.

### Modified Endpoints
- `POST /api/infrastructure/:organizationId/providers` — accepts `contabo` plus the
  `clientId` / `clientSecret` / `apiUser` / `apiPassword` fields.
- `POST /api/infrastructure/:organizationId/providers/:providerId/verify` — supports Contabo.

Progress is read through the existing `GET .../provisioning-jobs/:jobId`.

---

## Database Changes

None. `InfrastructureProvider.provider` and `Server.provider` are free-text `String`
columns. New `ProvisioningJob.type` values are `contabo_mail_server` and
`contabo_mail_server_deprovision`.

---

## Environment Variables

```env
CONTABO_CLIENT_ID=
CONTABO_CLIENT_SECRET=
CONTABO_API_USER=
CONTABO_API_PASSWORD=
CONTABO_DEFAULT_PRODUCT_ID=V153
CONTABO_DEFAULT_REGION=US-east
CONTABO_DEFAULT_IMAGE_ID=
CONTABO_DEFAULT_PERIOD=1
CONTABO_DEFAULT_SSH_KEY_IDS=
# Point these at the local mock to test without purchasing
CONTABO_API_BASE_URL=https://api.contabo.com
CONTABO_AUTH_URL=https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token
```

---

## Testing Checklist

### Against the mock (no cost)
- [x] OAuth token is fetched and cached
- [x] `{ data: [...] }` envelopes unwrap correctly
- [x] SSH secrets resolve to public keys; unknown IDs throw
- [x] Nothing is purchased at queue time
- [x] The worker purchases exactly one instance with the requested period
- [x] The real mail-stack cloud-init is transmitted (provision user, dovecot helper, ufw, port 25)
- [x] Polling passes through `provisioning` and reaches `running`
- [x] PTR is set for the IPv4
- [x] `findInstanceByIpv4` locates the instance for deprovision
- [x] Reinstall works as the free retry path
- [x] A post-purchase failure keeps the instance, records its ID, and warns against re-launching

### Against the live API (costs money — one 1-month instance)
- [ ] Instance boots and reaches `running`
- [ ] `ssh provision@<ip>` works with key-only auth
- [ ] `smtpinfra-mail-health` passes
- [ ] `dig -x <ip>` returns the hostname (validates the PTR payload guess)
- [ ] Platform DNS records resolve
- [ ] A test message leaves the box and is accepted
- [ ] Deprovision registers the cancellation

---

## Notes

**Cost.** The advertised monthly price is the 24-month rate; a 1-month term costs more, and
Contabo charges a one-time setup fee that is larger on short terms. Budget roughly €15–25
for a throwaway one-month test, and confirm the exact figure at checkout.

**Local mock.** `pnpm --filter backend mock:contabo` starts a stand-in on port 877 that
implements the token endpoint, instance create/get/reinstall/cancel, secrets and PTR. It
reports `provisioning` for the first two polls so the waiting path is genuinely exercised.
`GET /__state` inspects what was purchased; `POST /__reset` clears it.
