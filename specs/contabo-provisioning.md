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
- [x] **The API and the web store offer different contract terms.** This was
      previously recorded here as the web docs being wrong and "24 does not
      exist". That was itself wrong — both are accurate for their own channel:

      | Channel | Terms |
      |---|---|
      | API (`cntb` spec) | 1, 3, 6, 12 |
      | Web store checkout | 1, 12, 24 |

      So 3 and 6 are API-only, and 24 months is real but cannot be bought
      through this app. api.contabo.com documents the store's terms, which is
      why they looked like an error when checked against the spec.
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

### Verified by a live reinstall of 203485857 (2026-08-04)

Instance `203485857` was adopted and reinstalled twice with the real mail-stack
cloud-init, against the live API. A reinstall carries the **same `userData` as a
purchase**, so everything except the purchase call itself was exercised for free.

- [x] **`userData` size is not a problem.** 27,749 bytes raw was accepted. This
      was the "only a real purchase settles it" unknown; a reinstall settles it
      just as well, because it is the same field on the same API.
- [x] **A PTR change reaches the authority promptly, but public resolvers lag by
      the record TTL.** On one change both families resolved via `8.8.8.8` within
      ~2 minutes. On the next, the IPv6 PTR updated while the **IPv4 PTR kept
      serving the previous hostname from cache**, even though Contabo's API and
      its authoritative servers (`ns1/ns2.contabo.net`) both already held the new
      value. `setPtrRecord` sends `ttl: 86400` on create and a PUT carries only
      `{ ptr }`, so an existing long TTL is never reset.

      The practical rule: a 204 is not proof, and neither is a single `dig -x`
      against a public resolver — that can return a *stale* answer rather than an
      absent one, which is the more dangerous failure because it looks like a
      mismatch. Query the authoritative servers to confirm the write, and treat
      up to the TTL as the window before every receiving resolver agrees. Do not
      cut SMTP over on the API response alone.
- [x] **Forward-confirmed reverse DNS works end to end** once Cloudflare is
      configured: `acme8.goopbob.pro` resolved to both the IPv4 and IPv6, and the
      PTR resolved back to it.
- [x] SSH as `provision@` with key-only auth; FQDN set from cloud-init.
- [x] The job completed in 61s with zero warnings.

Four things that only a live run surfaced:

**Contabo prepends its own cloud-config, and it fails.** Ahead of ours it injects
a `bootcmd` that forces `PermitRootLogin yes` and ends with `pkill -HUP sshd`,
which exits 1 when nothing matches — so the module fails and
**`cloud-init status` reports `error` on every Contabo box**. Our `modules-final`
completed cleanly (247s). Do not gate provisioning success on `cloud-init status`;
it is a false negative here. Contabo's part also uses the deprecated
`chpasswd.list`, which trips a schema-validation warning.

**The SSH hardening was silently not applied.** The box came up with
`passwordauthentication yes`. `sshd` `Include`s `/etc/ssh/sshd_config.d/*.conf`
at the top of `sshd_config` and takes the **first** value it obtains for a
keyword, so a higher-numbered file has *lower* precedence — the inverse of the
convention most tooling uses. Our file was `99-smtpinfra-hardening.conf` and lost
`PasswordAuthentication` to cloud-init's `50-cloud-init.conf`. `PermitRootLogin`
survived only because nothing else set it. Now written as
`00-smtpinfra-hardening.conf`, with `ssh_pwauth: false` to stop cloud-init
emitting the conflicting directive at all. **This affected Hetzner identically** —
`buildMailServerCloudInit` is shared.

**`region` on the job record is the requested setting, not the instance's.** The
job recorded `region: "US-east"` while the API reports the instance is in `EU`. A
reinstall cannot move an instance between regions, so the two legitimately
disagree; the field should not be read as where the server actually is.

**A completed job does not mean the host is reachable.** `waitForInstanceRunning`
polls Contabo's instance status, which reflects the hypervisor rather than the
guest. On the second reinstall the job reported `completed` while SSH was still
closed. Treat `testServerProvisioning` as the readiness gate, not job completion.

### Remaining

**Needs one real purchase (~1 month, cheapest product)**
- [ ] `POST /v1/compute/instances` has never been executed. What is still
      unverified because of it, after the reinstall run above closed the rest:
  - [ ] the real status lifecycle (`manual_provisioning`, `pending_payment`) —
        a reinstall never enters these, since nothing is being paid for
  - [ ] setup fee and true 1-month price, both only shown at checkout
  - [x] ~~cloud-init booting the mail stack~~ — done via reinstall
  - [x] ~~`userData` size~~ — 27,749 bytes accepted
  - [x] ~~reinstall against a live instance~~ — done twice
  - [ ] cancel against a live instance — deliberately not run against
        `203485857`, which is being kept

  Note that the account already carries one instance, bought through the web
  panel rather than by this code: `203485857` / `vmi3485857`, V153 "Cloud VPS 4
  (2026) (no setup)", **region EU** (not the `US-east` default), Ubuntu 24.04,
  running. It is not in server inventory. It is the source of the live
  observations above, and reinstalling it is free — so it may be a cheaper way
  to exercise the cloud-init and `userData` size questions than buying another.

**Config before going live**
- [x] `PLATFORM_DNS_ZONE` was `smtpinfra.com` — which belongs to Fox and cannot
      be managed from this account — so every generated hostname was
      unresolvable. Now `evilinfra.tech`, standing in for it: registered at
      Porkbun — which is what makes registrar glue possible, mirroring
      production — with DNS delegated to Cloudflare.

      **This is not a value that can be changed later.** The zone name is
      written into the box's hostname, `/etc/mailname`, postfix `myhostname`,
      its TLS certificate and its PTR at the provider; none of those follow a
      change to the env var, so switching zones means reinstalling the server.
      Worse, it is embedded in every customer domain's delegation — their NS
      records point at `ns1.<host>.<platform zone>` — so a change forces every
      customer to re-delegate at their own registrar. It is a per-deployment
      constant. A deployment should use a zone its operator controls rather
      than sharing one, since server hostnames and customer delegations all
      depend on being able to administer it.
- [x] **Cloudflare, not the PowerDNS platform zone, is what makes a provisioned
      hostname publicly resolvable.** This is the single most important thing
      missing from these docs. `publishPlatformRecords` writes into a PowerDNS
      zone that nothing on the internet queries unless that zone is delegated to
      the PowerDNS host; the public A/AAAA come from
      `provisionNameserverAutomation`, which writes to Cloudflare. It runs **only
      when `provisionNameservers` is true**, so a launch without
      `--provision-nameservers` produces a host that never resolves. Applies to
      Hetzner identically.
- [x] `provisionNameserverAutomation` used to hard-require an active Porkbun
      provider as its first statement while treating Cloudflare as optional —
      backwards, since Porkbun only writes registrar glue records. A platform
      zone registered anywhere else therefore could not get public DNS at all.
      Porkbun is now skipped with a reason. The deprovision side had the same
      throw and was worse: the instance is already cancelled by that point, so it
      left the server row and DNS records half torn down.
- [ ] `PDNS_TARGETS` still points at the local dev container. That is tolerable
      because Cloudflare serves the public records, but the platform zone in
      PowerDNS is a local-only copy until a real target is registered as a
      `dns_target` row with `publicIp` and `nameserverHost`. Until one exists,
      `ensureClientDnsNamespace` reports `status: shared` and cannot build real
      per-client nameservers.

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

### Against the live API

Most of this was closed for free by reinstalling `203485857` rather than buying,
since a reinstall runs the identical pipeline with the identical `userData`.

- [x] Instance boots and reaches `running`
- [x] `ssh provision@<ip>` works with key-only auth
- [x] `dig -x <ip>` returns the hostname — confirmed at the authoritative
      servers for both families. Against a public resolver expect a lag of up to
      the record TTL; see the caveat above before gating on it
- [x] Platform DNS records resolve, forward-confirmed both directions (needs
      Cloudflare configured and `--provision-nameservers`)
- [x] `smtpinfra-mail-health` passes — `healthy`, all of postfix, dovecot,
      opendkim, opendmarc, pdns, rspamd and fail2ban active, TLS from a real
      Let's Encrypt certificate
- [x] **Certbot obtained a live Let's Encrypt certificate**, which is
      independent end-to-end proof of the DNS chain: the ACME challenge only
      succeeds if the hostname resolves publicly
- [ ] A test message leaves the box and is accepted
- [ ] Deprovision registers the cancellation — needs the bought instance;
      `203485857` is being kept, so cancel was not exercised against it

**Reachability is not implied by a completed job.** On the second reinstall the
job reported `completed` while SSH was still refused; `waitForInstanceRunning`
only watches Contabo's instance status, which is the hypervisor's view. Allow for
the guest to finish booting and installing before running the checks above.

---

## Notes

**Cost.** Read off Contabo's own checkout for Cloud VPS Plus 4 (V159):

| Term | Rate |
|---|---|
| 1 month | €13.50/mo |
| 12 months | €11.48/mo (−15%) |
| 24 months | €10.80/mo (−20%) |

**There is no setup fee** — the checkout shows "No Setup Fee" on every term. An
earlier note here claimed a one-time setup fee that is larger on short terms;
that was wrong, and it inflated the budget estimate.

The advertised "from" figure is the **24-month** rate, so a 1-month order costs
about 25% more per month than the headline. V153's 1-month price has not been
seen — only its "from €5.50/mo" marketing figure, which by this pattern is also
a 24-month rate. Budget for roughly €7–14 for a throwaway one-month V153 and
confirm at checkout.

Also from that screen, correcting the product table: **V159 carries 150 GB NVMe,
not 100 GB**, with 4 vCPU AMD EPYC, 8 GB RAM, 5 snapshots and a 500 Mbit/s port.

**Local mock.** `pnpm --filter backend mock:contabo` starts a stand-in on port 877 that
implements the token endpoint, instance create/get/reinstall/cancel, secrets and PTR. It
reports `provisioning` for the first two polls so the waiting path is genuinely exercised.
`GET /__state` inspects what was purchased; `POST /__reset` clears it.
