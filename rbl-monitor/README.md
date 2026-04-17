# RBL Monitor Production Notes

## Required services

Production needs the FastAPI `rbl-monitor` service running next to the backend.
The backend does not perform DNSBL lookups itself; it proxies to this service.

Set the backend env:

```env
RBL_MONITOR_URL=http://rbl-monitor:8000
```

Do not leave `RBL_MONITOR_URL` on `localhost` in production unless the monitor
is intentionally deployed as a localhost sidecar and
`RBL_MONITOR_ALLOW_LOCAL=true` is also set.

Set the monitor env:

```env
DATABASE_URL=postgresql://...
SPAMHAUS_DQS_KEY=...
ABUSIX_KEY=...
```

`SPAMHAUS_DQS_KEY` is required. `ABUSIX_KEY` is optional, but enabling it adds
the Abusix premium sources.

## Source coverage

The catalog count is split by target type:

- Without Abusix: 34 IP RBLs + 19 domain/URI RBLs = 53 total sources
- With Abusix: 37 IP RBLs + 20 domain/URI RBLs = 57 total sources

An IP-only scan should therefore check 34 sources without Abusix or 37 sources
with Abusix. It should not show 53 or 57 checked sources for one IP because the
remaining sources are domain/URI blocklists.

The monitor exposes these counts on `GET /health` and `GET /status`:

```json
{
  "rbls_total": 57,
  "ip_rbls_total": 37,
  "domain_rbls_total": 20
}
```

## Runtime behavior

The dashboard loads active server IPs from the app database, syncs missing IPs
into the monitor, and uses cached RBL results for 24 hours. On a dashboard
refresh, stale or never-checked server IPs are rechecked automatically.

Manual pasted-IP scans run immediately and return the per-RBL result table, but
they do not become part of the automatic server inventory.

## Smoke checks

From the production backend network:

```sh
curl -fsS "$RBL_MONITOR_URL/health"
```

Expected with Abusix enabled:

```json
{
  "ok": true,
  "dqs_configured": true,
  "abusix_enabled": true,
  "rbls_total": 57,
  "ip_rbls_total": 37,
  "domain_rbls_total": 20
}
```

