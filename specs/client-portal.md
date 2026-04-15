# Client Portal Spec

## Goal

`mail.smtpinfra.com` is the customer-facing transparency portal. It must expose client-safe operational state without exposing infrastructure controls, provider credentials, SSH data, raw secrets, or admin workflows.

## Audience

- Client account owners
- Client operators who need DNS, inbox, IP, logs, and reputation visibility

## Authentication

- Magic link or email OTP by default
- Optional password management only if explicitly enabled for client accounts
- Organization/client scoped access only
- No public signup without invitation or explicit provisioning
- No admin routes, infrastructure mutations, provider credentials, or SSH actions

## Information Architecture

### Overview

- Domains count and health
- Inboxes count and status
- Sending IPs count and reputation summary
- Recent DNS/log/reputation events
- Action items that are safe for clients, such as missing DNS records

### Domains

- Domain list
- Verification status
- Assigned nameservers
- DNS records required and current status
- SPF, DKIM, DMARC, MX, A record views
- Copy-safe DNS record values
- No provider API credentials or registrar controls

### Inboxes

- Inbox address
- Status
- Warmup status
- Daily/hourly limits
- Last SMTP/IMAP check
- Associated domain and server label
- No raw passwords, SMTP secrets, or IMAP secrets

### IPs

- Assigned IP address
- PTR hostname
- Blacklist status
- Reputation score
- Last check time
- Provider label only, no provider account controls

### Logs

- Scrubbed client-visible activity logs
- DNS verification events
- Inbox creation/removal events
- Reputation status changes
- Delivery/warmup events when available
- No SSH commands, provider API responses, tokens, raw headers with secrets, or internal stack traces

### Settings

- Profile
- Notification preferences
- Login/auth preferences
- Team access if needed
- No infrastructure provider settings

## Security Boundaries

- Portal backend routes must never expose:
  - Hetzner API keys
  - Cloudflare API keys
  - Porkbun API keys
  - SSH private keys
  - PowerDNS API keys
  - mailbox passwords
  - raw provisioning job input/result data containing sensitive metadata
- Portal database access should use a restricted DB role or read-only service layer where feasible.
- All server responses must be scoped by organization/client membership.
- Use a strict CSP and sanitize any HTML rendered from inbound email or logs.

## Analytics

- PostHog can be enabled for client portal usage analytics.
- Session replay is allowed only with aggressive masking:
  - mask all inputs
  - mask text by default
  - avoid recording DNS record copy modals if values are sensitive
- Admin pages must not share the same recording policy.

## Non-Goals

- No Hetzner launch wizard
- No infrastructure provider credentials
- No SSH health console
- No PowerDNS target management
- No Smartlead admin controls
- No campaign operations unless explicitly scoped for clients later
