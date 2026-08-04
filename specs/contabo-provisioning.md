# Contabo Provisioning Feature Spec

**Module Owner:** This session
**Status:** In Progress — implemented and tested against a mock; live launch not yet run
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

      Against a live account **every** plural path returns 500 "Internal Server
      Error, retry or contact support" — including `?ips=` and the single-record
      form, so this is not a missing-parameter problem. `/v1/dns/zones` and
      `/v1/dns/zones/audits` behave the same. The routes exist; the DNS service
      is failing. **Worth a Contabo support ticket** — the response says so.

      The client dispatches on IP family and uses the cntb payloads, verified
      against a mock that enforces the same rules: IPv4 set via PUT, IPv6 via
      POST. So **PTR will start being set automatically once Contabo fixes the
      service**, with no code change.

- [x] `cntb` ships the DNS client but exposes **no `dns`/`ptr` subcommand**, and
      the Terraform provider has had an open rDNS feature request since 2024 —
      so the Go SDK is currently the only programmatic path.

### Remaining
- [x] SSH secret created — `secretId=439897` ("dev"), holding the provisioning
      public key. Note the LIST endpoint omits `value`; only
      `GET /v1/secrets/{id}` returns the key, so each secret is re-fetched.
- [ ] End-to-end live launch: boot, key-only SSH, `smtpinfra-mail-health`, manual PTR, test send
- [ ] Gate SMTP cutover on an actual `dig -x <ip> @ns1.contabo.net` check rather
      than on the API's 204 — PTR propagation is not instant
- [ ] Setup fee and 1-month pricing — only visible at checkout
- [ ] Optional: Contabo cloud firewall support (currently host-level ufw only)

### Key Files
- `backend/src/integrations/contabo.integration.ts` — API client
- `backend/src/services/infrastructure.service.ts` — `provisionContaboMailServer`,
  `runContaboMailServerProvisioningJob`, `deprovisionContaboMailServer`
- `backend/src/queues/provisioning.queue.ts`, `provisioning.worker.ts`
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

Contabo instances are **prepaid for a fixed term** (1, 12, or 24 months) and are **not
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
