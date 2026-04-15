# Admin Layer Security And Migration Spec

## Goal

Move infrastructure operations into a hardened internal admin surface while keeping the customer portal simple and low-risk.

## Recommended Domain

Use `admin.smtpinfra.com` behind a zero-trust gate. A separate obscure domain can reduce noise, but it must not be treated as a primary security control.

## Access Model

- Initial allowlist: `fox@mortonstreet.ai`
- Disable public signup
- Prefer SSO through Cloudflare Access, Google Workspace, or another IdP
- Require phishing-resistant MFA or passkeys at the IdP
- Keep app-level session auth after the zero-trust gate
- Short session lifetime for admin
- Audit every provisioning action

## Admin Surface

- Hetzner launch wizard
- Infrastructure provider status
- Cloudflare/Porkbun/Hetzner verification
- DNS target and PowerDNS health
- Server SSH health and provisioning tests
- Domain and mailbox provisioning controls
- Reputation and RBL monitoring
- Smartlead integration and campaign controls
- Internal logs and provisioning job history

## Secret Boundaries

Secrets should live in the admin/backend runtime environment, not in the frontend and not duplicated in client portal storage.

Runtime secrets:

- `HETZNER_API_KEY`
- `CLOUDFLARE_API_KEY`
- `PORKBUN_API_KEY`
- `PORKBUN_SECRET_KEY`
- `SSH_PROVISION_PRIVATE_KEY`
- `PDNS_API_KEY` when using shared PowerDNS targets
- `ENCRYPTION_KEY`
- database credentials

The client portal deployment should not have Hetzner, Porkbun, Cloudflare, SSH, or PowerDNS write credentials.

## Deployment Split

### Phase 1: Route Separation

- Keep one deployment.
- Add admin-only route group and client-only route group.
- Enforce server-side authorization on every route.
- Remove public links to admin.

### Phase 2: Domain Separation

- `admin.smtpinfra.com` for internal admin
- `mail.smtpinfra.com` for client portal
- Separate CSP, analytics, and session policies
- Separate PostHog projects or recording settings

### Phase 3: Runtime Separation

- Separate admin backend from portal backend.
- Admin backend has infrastructure secrets.
- Portal backend has restricted read/client mutation permissions.
- Use separate DB roles at minimum.

### Phase 4: Infrastructure Separation

- Optionally host admin backend on a separate Hetzner VPS.
- Restrict DB/network access by firewall.
- Limit SSH egress to managed mail servers.
- Keep client portal unable to reach SSH/provider APIs.

## Provisioning Security Target

Hetzner launch should standardize on:

- One project-level Hetzner SSH key pair for provisioning
- `HETZNER_DEFAULT_SSH_KEY_IDS` containing the Hetzner project SSH key ID
- `SSH_PROVISION_PRIVATE_KEY` containing the base64 private key
- Cloud-init creating a `provision` user with that public key
- Root-owned provisioning scripts
- SSH-only `smtpinfra-mail-health` for Postfix, Dovecot, Rspamd, Fail2ban, TLS, and queue state instead of public admin ports
- Let’s Encrypt TLS reported by the health probe before a mail server is marked production-ready
- Future hardening: restrict `provision` sudo to specific SMTPInfra wrapper scripts instead of unrestricted sudo

## Analytics Policy

- Admin: product analytics only, no session replay by default
- Client portal: session replay allowed with all inputs/text masked
- Never record provider settings, SSH pages, raw logs, DNS provider forms, or credentials

## Non-Goals

- Obscurity as primary security
- Shared admin/client credentials
- Client-triggered SSH actions
- Client visibility into raw infrastructure job metadata
