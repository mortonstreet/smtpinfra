# Reputation RBL Monitor Execution Pack

**Status:** Ready for implementation
**Priority:** Critical
**Target surface:** `frontend/app/dashboard/reputation/page.tsx`
**Backend surface:** new RBL monitor service plus authenticated dashboard proxy routes

## Objective

Replace the existing reputation tab's blacklist logic with infrastructure-level
RBL health monitoring for shared sending IPs and sending domains. The browser
must show cached health from the monitor and must not perform DNSBL lookups or
receive Spamhaus/Abusix keys.

This is not a client-domain checker. The monitored inventory is the small set
of shared sending infrastructure:

- Hetzner sending IPs
- MX IPs
- nameserver IPs
- sending domains used in MAIL FROM and DKIM
- nameserver and MX hostnames

Client domains should not be bulk-checked because they route through the same
shared IPs and add query volume without improving the signal.

## Current Repo Findings

The current implementation is not compatible with the new requirements:

- `backend/src/services/blacklist.service.ts` checks only 5 IP DNSBLs and uses
  public Spamhaus (`zen.spamhaus.org`) instead of DQS.
- `backend/src/queues/reputation.worker.ts` creates a `blacklist_added` alert
  every scheduled run for listed IPs. The manual service path has partial
  de-duping, but it is active-alert based, not state-change based.
- `ip_reputation.blacklistStatus` stores per-check snapshots, but there is no
  dedicated current-state table keyed by `(target, rbl)` and no append-only
  state-change event table.
- The Domains tab is DNS authentication health, not domain RBL health.
- `frontend/app/dashboard/reputation/page.tsx` is wired to old IP score,
  domain auth, warmup, deliverability, and reputation alert APIs.
- The old `BLACKLIST_PROVIDERS` exported from `shared/types/src/reputation.ts`
  must not be the source of truth for infrastructure RBL checks.

## Architecture Decision

Use a dedicated RBL monitor service for DNSBL execution and state persistence,
then expose it to the browser through authenticated dashboard routes.

Do not run this directly in the browser:

- DNSBL lookups need server-side DNS access.
- Spamhaus DQS and Abusix keys must remain server-only.
- `/status` needs to be cached DB data so the UI can poll without external DNS
  traffic.

Recommended integration:

1. Add a new `rbl-monitor/` FastAPI service using the provided Python spec.
2. Store monitor tables in Postgres. Either use the same Postgres database as
   the app with prefixed monitor tables, or use a dedicated `rbl_monitor`
   database. Dedicated DB is lower coupling; same DB is easier for local dev.
3. Add authenticated Express proxy routes under the existing reputation API.
4. Replace the Reputation tab data hooks and UI with monitor status, target
   health, active listings, recent events, and on-demand check/discover actions.
5. Disable the old recurring blacklist check path so duplicate legacy alerts
   stop. Keep warmup sync only if that UI remains elsewhere.

## Spec Corrections Required Before Coding

The supplied spec is close, but implement these corrections:

### DNS Errors Must Not Delist

The sample `save_results_and_detect_changes()` treats any non-ratelimit DNS
error as `listed=false`. If a target was previously listed and the next lookup
times out, that code writes a false `delisted` event.

Required behavior:

- NXDOMAIN means clean and may transition listed -> delisted.
- A real A response that is not a known Spamhaus error means listed.
- Spamhaus `127.255.255.254` and `127.255.255.255` mean error and must not
  change state or alert.
- Other DNS failures mean unknown for that RBL. Store the error for visibility,
  but do not change `listed` from true to false and do not emit delisted.

Implementation detail: make lookup result explicit:

```python
status = "listed" | "clean" | "error"
```

State-change events only occur for `listed` and `clean` observations.

### RBL Count Mismatch

The prose says 53 total RBLs and 29 IP RBLs, but the provided code block
contains 36 IP RBLs and 14 domain RBLs, which is 50 total. Treat the code block
as the catalog for the first implementation and add a follow-up task to confirm
the missing 3 entries if 53 is a contractual number.

### Abusix Is Optional

The env list marks `ABUSIX_KEY` as required, while the implementation notes say
to skip Abusix if it is absent. Use this rule:

- `SPAMHAUS_DQS_KEY` is required.
- `ABUSIX_KEY` is optional.
- If `ABUSIX_KEY` is empty, exclude Abusix RBLs from the catalog and surface
  `abusix_enabled=false` in `/status.summary`.
- For Abusix IP checks, use `black`, `exploit`, and `authbl` namespaces. Do
  not use `combined` unless the implementation also ignores non-alertable
  policy return codes.
- For Abusix domain checks, use `dblack`. Do not use `combined` for domain
  lookups.
- Do not use Abusix `nod` or `noip` as alerting blocklists. They are scoring
  signals, not listing alerts.

### Cron Must Avoid Double Runs

The supplied cron runs both IP checks and full checks at the top of every hour,
and both examples call the same endpoint. Add type-specific endpoints or a
query parameter:

- `POST /check/infrastructure?target_type=ip` every 15 minutes
- `POST /check/infrastructure?target_type=all` hourly

or:

- `POST /check/infrastructure/ips`
- `POST /check/infrastructure/all`

### Redact DNS Lookup Hosts

Never return full Spamhaus or Abusix lookup hostnames to the browser because
they contain service keys. If lookup evidence is needed, return:

- RBL display name
- target
- response IP
- checked_at
- error code
- a redacted host such as `{target}.REDACTED.zen.dq.spamhaus.net`

## New Service File Pack

Create:

```text
rbl-monitor/
  main.py
  checker.py
  discovery.py
  db.py
  alerter.py
  models.py
  requirements.txt
  Dockerfile
  docker-compose.yml
  .env.example
  tests/
    test_checker.py
    test_state_changes.py
    test_status_api.py
```

### `checker.py`

Responsibilities:

- Build IP and domain RBL catalogs from env-backed keys.
- Reverse IPv4 only at query time.
- Query DNS with `aiodns`.
- Classify each lookup as `listed`, `clean`, or `error`.
- Treat Spamhaus error codes as `error`, never listed.
- Cap per-target RBL query concurrency at 80.

Required exported functions:

```python
build_ip_rbls(dqs_key: str, abusix_key: str | None) -> list[RblDefinition]
build_domain_rbls(dqs_key: str, abusix_key: str | None) -> list[RblDefinition]
reverse_ip(ip: str) -> str
dns_lookup(resolver: aiodns.DNSResolver, fqdn: str) -> LookupResult
check_target(target: str, target_type: Literal["ip", "domain"], ...) -> list[CheckResult]
```

### `db.py`

Responsibilities:

- Run idempotent schema creation on startup.
- Upsert current state.
- Insert append-only events only on state change.
- Preserve listed state during DNS errors.
- Store alert delivery records.

Schema should start from the supplied SQL, with these additions:

```sql
ALTER TABLE monitored_targets
  ADD COLUMN IF NOT EXISTS organization_id TEXT,
  ADD COLUMN IF NOT EXISTS client_id TEXT,
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;

ALTER TABLE blacklist_status
  ADD COLUMN IF NOT EXISTS target_type TEXT CHECK (target_type IN ('ip', 'domain')),
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'clean'
    CHECK (status IN ('listed', 'clean', 'error')),
  ADD COLUMN IF NOT EXISTS first_listed_at TIMESTAMPTZ;

ALTER TABLE blacklist_events
  ADD COLUMN IF NOT EXISTS target_type TEXT CHECK (target_type IN ('ip', 'domain'));
```

State-change algorithm:

1. Read previous `blacklist_status` row.
2. If new result is `error`, update `error` and `last_checked`, keep previous
   `listed`, `status`, `response`, and `first_listed_at`. If no previous row,
   insert `listed=false`, `status='error'`, no event.
3. If new result is `listed`, upsert `listed=true`, write `listed` event only
   when previous row is missing or previous `listed=false`.
4. If new result is `clean`, upsert `listed=false`, write `delisted` event only
   when previous `listed=true`.
5. Never write events for unchanged listed or unchanged clean.

### `discovery.py`

Responsibilities:

- Discover targets from seed domains through MX, NS, A, SPF, and PTR checks.
- Store plain IPs only.
- Store domains and hostnames without trailing dots.
- Use `ON CONFLICT DO NOTHING`.

Correction to sample logic:

- For `include:` SPF mechanisms, fetch the included domain TXT and parse its
  SPF `ip4:` entries one level deep. Do not rely only on A records for SPF
  includes.

### `alerter.py`

Responsibilities:

- Send Slack messages only for new events returned by state-change logic.
- Check `alert_log` before sending if retrying or reprocessing events.
- Insert one `alert_log` row per successfully sent notification.
- Gracefully skip Slack if `SLACK_WEBHOOK_URL` is absent.

### `main.py`

Required endpoints:

```text
GET    /health
GET    /status
GET    /status/{target}
GET    /events?limit=50&event_type=listed|delisted
GET    /targets
POST   /targets
DELETE /targets/{target}
POST   /discover
POST   /check
POST   /check/infrastructure
POST   /check/infrastructure/ips
POST   /check/infrastructure/all
GET    /delist/{target}/{rbl}
```

`/status` must never run DNS queries. It reads only from `blacklist_status`,
`blacklist_events`, and `monitored_targets`.

## Existing App Integration Pack

### Backend Proxy

Add an authenticated proxy/client layer in the existing Express backend:

```text
backend/src/services/rbl-monitor.service.ts
backend/src/api/controllers/rbl-monitor.controller.ts
```

Extend:

```text
backend/src/api/routes/reputation.ts
shared/types/src/reputation.ts
shared/types/src/requests/reputation.ts
frontend/lib/config.ts
frontend/hooks/api/useReputation.ts
```

Proxy routes:

```text
GET    /reputation/:organizationId/infra/status
GET    /reputation/:organizationId/infra/status/:target
GET    /reputation/:organizationId/infra/events
GET    /reputation/:organizationId/infra/targets
POST   /reputation/:organizationId/infra/targets
DELETE /reputation/:organizationId/infra/targets/:target
POST   /reputation/:organizationId/infra/discover
POST   /reputation/:organizationId/infra/check
POST   /reputation/:organizationId/infra/check/infrastructure
GET    /reputation/:organizationId/infra/delist/:target/:rbl
```

The proxy must:

- Enforce current organization membership with existing auth middleware.
- Inject `organization_id` into monitor requests where applicable.
- Keep RBL service base URL in env, for example `RBL_MONITOR_URL`.
- Use short timeouts for status reads and longer timeouts for on-demand checks.
- Return the monitor response shape unchanged except for auth-scoped fields.

### Frontend Replacement

Replace the top-level reputation tab wiring in
`frontend/app/dashboard/reputation/page.tsx`.

New first-screen sections:

- Summary cards: IPs clean, domains clean, active listings, last checked.
- Active listings table: target, type, RBL, response, detected_at, delist link.
- Target health table: target, label, type, listed count, error count,
  last checked, actions.
- Recent events: listed and delisted history.
- Actions: Run check, Discover from seed domains, Add target.

Remove old primary dependencies from this page:

- `useIpReputations`
- `useDomainHealths`
- `useTriggerBlacklistCheck`
- `useTriggerDnsCheck`
- old active `ReputationAlerts` as the source of blacklist truth

Keep warmup and deliverability only if product still wants those as secondary
tabs. They should not drive the infrastructure health summary.

New hooks:

```typescript
useRblStatus()
useRblTargetStatus(target)
useRblEvents(filters)
useRblTargets()
useRunRblCheck()
useDiscoverRblTargets()
useAddRblTarget()
useRemoveRblTarget()
useRblDelistUrl(target, rbl)
```

Query behavior:

- Poll `useRblStatus()` every 30 seconds.
- Poll `useRblEvents()` every 30 to 60 seconds.
- Do not call `/check` automatically from the browser.
- After a check/discover mutation, invalidate status, events, and targets.

## Legacy Code Retirement

Do not delete old warmup or deliverability code in the first implementation
unless the product removes those sections. Do retire old blacklist paths:

- Stop scheduling `scheduleRecurringBlacklistCheck()` in `backend/src/worker.ts`
  after the monitor cron is deployed.
- Stop using `backend/src/services/blacklist.service.ts` as the source of
  truth for the reputation tab.
- Keep old IP detail pages temporarily, but route blacklist details to the new
  target detail endpoint or replace the old page entirely.
- Ensure `reputation_alert` is not created for infrastructure RBL listings by
  old worker code after cutover.

## Deployment Pack

### Env Vars

RBL monitor service:

```text
DATABASE_URL=postgresql://rbl:PASSWORD@db:5432/rbl_monitor
SPAMHAUS_DQS_KEY=
ABUSIX_KEY=
SLACK_WEBHOOK_URL=
SEED_DOMAINS=
```

Existing backend:

```text
RBL_MONITOR_URL=http://rbl-monitor:8000
```

### Coolify Cron

Use separate endpoints to avoid double-runs:

```text
*/15 * * * * curl -X POST http://rbl-monitor:8000/check/infrastructure/ips
0 * * * *    curl -X POST http://rbl-monitor:8000/check/infrastructure/all
```

### Docker Compose

Add `rbl-monitor` service to the deploy stack. If using the existing Postgres,
do not add a second Postgres service. If using a dedicated DB, include the
`db` service from the supplied spec and point `DATABASE_URL` to it.

## Acceptance Criteria

### Monitor correctness

- Spamhaus DQS hostnames contain the DQS key server-side.
- Abusix zones are skipped when `ABUSIX_KEY` is absent.
- IPs are stored in normal dotted notation and reversed only in `checker.py`.
- NXDOMAIN records produce clean results.
- Spamhaus `127.255.255.254` and `127.255.255.255` produce errors and never
  listings or alerts.
- DNS timeout/SERVFAIL errors do not create delisted events.
- First listed observation creates one `listed` event.
- Repeated listed checks create zero additional events.
- Clean -> listed creates one event.
- Listed -> clean creates one `delisted` event.
- Repeated clean checks create zero events.
- `/status` performs zero DNS queries.

### Browser behavior

- Reputation tab loads from `/reputation/:organizationId/infra/status`.
- Status polling does not trigger checks.
- Active listing count is based on targets with active listed rows, not total
  historical events.
- Target detail shows all configured RBLs with clean/listed/error state.
- Delist links are available for known RBLs.
- No response payload exposes Spamhaus or Abusix keys.

### Cutover behavior

- Legacy BullMQ blacklist schedule no longer creates duplicate alerts.
- Old public Spamhaus lookups are no longer used for the reputation tab.
- Coolify cron can run monitor checks without Redis/BullMQ.
- Startup discovery runs only when `SEED_DOMAINS` is set and target table is
  empty.

## Implementation Order

1. Build `rbl-monitor` service, schema, checker, discovery, status endpoints,
   and unit tests with fake DNS resolver behavior.
2. Add Docker/Coolify env and cron wiring.
3. Add Express authenticated proxy routes and shared TypeScript response types.
4. Replace reputation page hooks and UI with RBL monitor status.
5. Disable old recurring blacklist schedule and remove old blacklist alerting
   from the active path.
6. Run local monitor tests, backend typecheck, frontend build, and an end-to-end
   smoke test against seeded local targets.
7. Deploy with `SEED_DOMAINS`, run `/discover`, run `/check/infrastructure/all`,
   then confirm `/status` in the browser.

## Test Fixtures

Use a fake DNS resolver in unit tests:

```text
listed.test.rbl -> 127.0.0.2
clean.test.rbl -> NXDOMAIN
ratelimit.test.rbl -> 127.255.255.254
fake-positive.test.rbl -> 127.255.255.255
timeout.test.rbl -> timeout error
servfail.test.rbl -> DNS error
```

State-change matrix:

```text
missing + clean      -> no event
missing + listed     -> listed event
clean + clean        -> no event
clean + listed       -> listed event
listed + listed      -> no event
listed + clean       -> delisted event
listed + error       -> no event, keep listed=true
clean + error        -> no event, keep listed=false
missing + error      -> no event, status=error
```

## Open Decisions

- Confirm whether the final RBL catalog must be exactly 53 entries. The provided
  list has 50 entries.
- Confirm whether monitor data is global operator infrastructure or scoped by
  organization in the UI. The execution pack assumes organization-scoped proxy
  access with monitor rows optionally carrying `organization_id`.
- Confirm whether warmup and deliverability remain on the Reputation page or
  move to a separate deliverability page after this cutover.
