# Servers Feature Spec

**Module Owner:** This session
**Status:** Mostly Complete
**Dependencies:** settings.md (workspace context)
**Sidebar Section:** Infrastructure

---

## Implementation Status

### Completed
- [x] Server connection (VPS providers)
- [x] Server status monitoring
- [x] Domain CRUD operations
- [x] DNS record generation (SPF, DKIM, DMARC)
- [x] DNS verification system
- [x] Inbox credentials display
- [x] SMTP/IMAP connection testing
- [x] Hetzner mail bootstrap installs Rspamd, Fail2ban, Certbot TLS automation, and Postfix queue health probe
- [x] Daily sending limits per inbox
- [x] Servers list page UI
- [x] Server detail page UI (Domains / Inboxes / Settings tabs)
- [x] Domain management UI
- [x] Inbox management UI (`/dashboard/mailboxes`)
- [x] Warmup toggle + stats UI per inbox
- [x] Bulk inbox operations
- [x] IMAP configuration modal

### Remaining
- [ ] IP address management UI (IPs tab on server detail, `AddIpModal`)
- [ ] Admin UI for mail health probe output: service state, TLS mode, queue depth, and Fail2ban jail counts
- [ ] Warmup integration — Instantly API client (`integrations/instantly.ts`)
- [ ] Warmup integration — Smartlead API client (`integrations/smartlead.ts`)
- [ ] `warmup-sync.worker.ts` — sync warmup stats from providers

### Key Files

---

## Overview

The Servers module is the **core infrastructure feature** of SMTP INFRA. It allows users to connect their 3rd party VPS providers (ColoCrossing, RackNerd, UpCloud), manage IP addresses, add domains with DNS verification, and automatically generate inboxes ready for sending. This module also integrates with warmup services (Instantly, Smartlead) to prepare inboxes for cold outreach.

---

## User Flow

### Flow 1: Connect a Server
1. User goes to Servers tab
2. Clicks "+ Add Server"
3. Enters server details (hostname, IP, SMTP/IMAP credentials)
4. System tests connection
5. Server appears in list with status

### Flow 2: Add Domain & Generate Inboxes
1. User selects a server
2. Clicks "Add Domain"
3. Enters domain name (e.g., `acme.com`)
4. System generates required DNS records (SPF, DKIM, DMARC)
5. User copies records and adds to their DNS provider
6. User clicks "Verify DNS"
7. Once verified, system auto-generates inboxes (e.g., `john@acme.com`, `sales@acme.com`)
8. Inboxes appear with credentials ready for use

### Flow 3: Enable Warmup
1. User views inbox list
2. Clicks "Enable Warmup" on an inbox
3. System calls Instantly/Smartlead API to start warming
4. Warmup status shown per inbox
5. After ~2 weeks, inbox ready for campaigns

### Flow 4: Provision Hetzner Mail Server
1. Admin launches a Hetzner server from the wizard
2. Cloud-init installs Postfix, Dovecot, OpenDKIM, PowerDNS, Rspamd, Fail2ban, Certbot, and the SMTPInfra mailbox helpers
3. Platform DNS and registrar glue are published for the mail hostname and generated nameservers
4. Certbot retries certificate issuance with a self-signed TLS fallback until DNS propagation allows Let’s Encrypt
5. SMTPInfra can call `/usr/local/bin/smtpinfra-mail-health` over SSH to inspect service state, TLS mode, Fail2ban state, and Postfix queue depth

---

## Data Model

### TypeScript Interfaces

```typescript
// Server (VPS Connection)
interface Server {
  id: string;
  workspaceId: string;
  name: string;                         // friendly name
  hostname: string;                     // mail.example.com
  ipAddress: string;                    // primary IP
  provider?: string;                    // colocrossing, racknerd, upcloud
  status: 'connected' | 'disconnected' | 'error';
  smtpConfig: SmtpConfig;
  imapConfig?: ImapConfig;
  lastCheckedAt?: Date;
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

interface SmtpConfig {
  host: string;
  port: number;
  username: string;
  password: string;                     // encrypted
  encryption: 'none' | 'ssl' | 'tls';
}

interface ImapConfig {
  host: string;
  port: number;
  username: string;
  password: string;                     // encrypted
  encryption: 'none' | 'ssl' | 'tls';
}

// IP Address
interface IpAddress {
  id: string;
  workspaceId: string;
  serverId: string;
  address: string;
  type: 'primary' | 'additional';
  status: 'active' | 'warming' | 'paused' | 'blacklisted';
  reputationScore?: number;             // 0-100
  createdAt: Date;
  updatedAt: Date;
}

// Domain
interface Domain {
  id: string;
  workspaceId: string;
  serverId: string;
  name: string;                         // acme.com
  dnsRecords: DnsRecords;
  dnsStatus: DnsStatus;
  verifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface DnsRecords {
  spf: {
    type: 'TXT';
    host: '@';
    value: string;                      // v=spf1 ip4:x.x.x.x ~all
  };
  dkim: {
    type: 'TXT';
    host: string;                       // selector._domainkey
    value: string;                      // public key
  };
  dmarc: {
    type: 'TXT';
    host: '_dmarc';
    value: string;                      // v=DMARC1; p=none; ...
  };
}

interface DnsStatus {
  spf: { valid: boolean; error?: string; checkedAt?: Date };
  dkim: { valid: boolean; error?: string; checkedAt?: Date };
  dmarc: { valid: boolean; error?: string; checkedAt?: Date };
}

// Inbox (Email Account)
interface Inbox {
  id: string;
  workspaceId: string;
  serverId: string;
  domainId: string;
  email: string;                        // john@acme.com
  displayName: string;                  // John Smith
  smtpCredentials: SmtpCredentials;
  imapCredentials?: ImapCredentials;
  status: 'active' | 'warming' | 'paused' | 'disabled';
  warmupConfig?: WarmupConfig;
  sendingLimits: SendingLimits;
  stats: InboxStats;
  createdAt: Date;
  updatedAt: Date;
}

interface SmtpCredentials {
  host: string;
  port: number;
  username: string;
  password: string;                     // encrypted
  encryption: 'ssl' | 'tls';
}

interface ImapCredentials {
  host: string;
  port: number;
  username: string;
  password: string;                     // encrypted
  encryption: 'ssl' | 'tls';
}

interface WarmupConfig {
  provider: 'instantly' | 'smartlead';
  externalId?: string;                  // ID in provider's system
  enabled: boolean;
  dailyTarget: number;                  // emails per day
  rampUpPerDay: number;                 // increase per day
  replyRate: number;                    // % of replies to generate
  startedAt?: Date;
}

interface SendingLimits {
  maxPerHour: number;
  maxPerDay: number;
  currentHourCount: number;
  currentDayCount: number;
  lastResetAt: Date;
}

interface InboxStats {
  totalSent: number;
  totalDelivered: number;
  totalBounced: number;
  totalReplies: number;
  warmupSent?: number;
  warmupInbox?: number;                 // landed in inbox
  warmupSpam?: number;                  // landed in spam
}
```

### Prisma Schema

```prisma
model Server {
  id           String    @id @default(cuid())
  workspaceId  String
  name         String
  hostname     String
  ipAddress    String
  provider     String?
  status       String    @default("disconnected")
  smtpConfig   Json
  imapConfig   Json?
  lastCheckedAt DateTime?
  errorMessage String?
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  workspace    Workspace   @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  ipAddresses  IpAddress[]
  domains      Domain[]
  inboxes      Inbox[]

  @@index([workspaceId])
  @@index([status])
}

model IpAddress {
  id              String   @id @default(cuid())
  workspaceId     String
  serverId        String
  address         String
  type            String   @default("primary")
  status          String   @default("active")
  reputationScore Int?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  server    Server    @relation(fields: [serverId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, address])
  @@index([workspaceId])
  @@index([serverId])
}

model Domain {
  id          String    @id @default(cuid())
  workspaceId String
  serverId    String
  name        String
  dnsRecords  Json
  dnsStatus   Json      @default("{}")
  verifiedAt  DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  server    Server    @relation(fields: [serverId], references: [id], onDelete: Cascade)
  inboxes   Inbox[]

  @@unique([workspaceId, name])
  @@index([workspaceId])
  @@index([serverId])
}

model Inbox {
  id              String   @id @default(cuid())
  workspaceId     String
  serverId        String
  domainId        String
  email           String
  displayName     String
  smtpCredentials Json
  imapCredentials Json?
  status          String   @default("active")
  warmupConfig    Json?
  sendingLimits   Json
  stats           Json     @default("{}")
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  workspace Workspace  @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  server    Server     @relation(fields: [serverId], references: [id], onDelete: Cascade)
  domain    Domain     @relation(fields: [domainId], references: [id], onDelete: Cascade)
  campaigns CampaignInbox[]
  emails    Email[]

  @@unique([workspaceId, email])
  @@index([workspaceId])
  @@index([serverId])
  @@index([domainId])
  @@index([status])
}
```

---

## API Endpoints

### Smartlead Reference

| Smartlead Endpoint | SMTP INFRA Equivalent |
|--------------------|----------------------|
| `POST /api/v1/email-accounts/save` | `POST /api/v1/inboxes` |
| `GET /api/v1/email-accounts/:id` | `GET /api/v1/inboxes/:id` |
| `GET /api/v1/email-accounts/` | `GET /api/v1/inboxes` |
| `POST /api/v1/email-accounts/:id/warmup` | `POST /api/v1/inboxes/:id/warmup` |
| `GET /api/v1/email-accounts/:id/warmup-stats` | `GET /api/v1/inboxes/:id/warmup-stats` |

### Servers

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/servers` | List all servers in workspace |
| POST | `/api/v1/servers` | Add new server |
| GET | `/api/v1/servers/:id` | Get server details |
| PATCH | `/api/v1/servers/:id` | Update server config |
| DELETE | `/api/v1/servers/:id` | Remove server |
| POST | `/api/v1/servers/:id/test` | Test server connection |
| POST | `/api/v1/servers/:id/refresh` | Refresh server status |

### IP Addresses

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/servers/:serverId/ips` | List IPs for server |
| POST | `/api/v1/servers/:serverId/ips` | Add IP to server |
| DELETE | `/api/v1/servers/:serverId/ips/:ipId` | Remove IP |

### Domains

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/domains` | List all domains in workspace |
| POST | `/api/v1/domains` | Add new domain |
| GET | `/api/v1/domains/:id` | Get domain details with DNS records |
| PATCH | `/api/v1/domains/:id` | Update domain |
| DELETE | `/api/v1/domains/:id` | Remove domain |
| POST | `/api/v1/domains/:id/verify` | Verify DNS records |
| GET | `/api/v1/domains/:id/dns-records` | Get required DNS records to add |

### Inboxes

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/inboxes` | List all inboxes in workspace |
| POST | `/api/v1/inboxes` | Create new inbox |
| GET | `/api/v1/inboxes/:id` | Get inbox details |
| PATCH | `/api/v1/inboxes/:id` | Update inbox (name, limits) |
| DELETE | `/api/v1/inboxes/:id` | Remove inbox |
| POST | `/api/v1/inboxes/:id/test` | Test SMTP/IMAP connection |
| POST | `/api/v1/inboxes/:id/warmup` | Enable/configure warmup |
| DELETE | `/api/v1/inboxes/:id/warmup` | Disable warmup |
| GET | `/api/v1/inboxes/:id/warmup-stats` | Get warmup statistics |
| POST | `/api/v1/inboxes/bulk` | Create multiple inboxes |

---

## UI Components

### Servers List Page

```
┌─────────────────────────────────────────────────────────────────┐
│  Servers                                         [+ Add Server]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─ Server Card ───────────────────────────────────────────────┐│
│  │                                                              ││
│  │  mail-01.acme.com                          ● Connected       ││
│  │  192.168.1.100 • ColoCrossing                                ││
│  │                                                              ││
│  │  ┌───────────┐ ┌───────────┐ ┌───────────┐                  ││
│  │  │     3     │ │     2     │ │    12     │                  ││
│  │  │   IPs     │ │  Domains  │ │  Inboxes  │                  ││
│  │  └───────────┘ └───────────┘ └───────────┘                  ││
│  │                                                              ││
│  │  [View Details]                          [···]               ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Server Card ───────────────────────────────────────────────┐│
│  │                                                              ││
│  │  mail-02.acme.com                          ○ Disconnected    ││
│  │  192.168.1.101 • RackNerd                                    ││
│  │                                                              ││
│  │  ┌───────────┐ ┌───────────┐ ┌───────────┐                  ││
│  │  │     1     │ │     0     │ │     0     │                  ││
│  │  │   IPs     │ │  Domains  │ │  Inboxes  │                  ││
│  │  └───────────┘ └───────────┘ └───────────┘                  ││
│  │                                                              ││
│  │  [View Details]                          [···]               ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Add Server Modal

```
┌─────────────────────────────────────────────────────────────────┐
│  Add Server                                               [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Server Name                                                     │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Main Mail Server                                             ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  Hostname                                                        │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ mail.acme.com                                                ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  IP Address                                                      │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ 192.168.1.100                                                ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  Provider (optional)                                             │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ ColoCrossing                                             ▼  ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  SMTP Configuration                                              │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  SMTP Host               Port          Encryption                │
│  ┌─────────────────┐    ┌──────┐      ┌─────────────┐           │
│  │ mail.acme.com   │    │ 587  │      │ TLS      ▼ │           │
│  └─────────────────┘    └──────┘      └─────────────┘           │
│                                                                  │
│  Username                                                        │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ admin@mail.acme.com                                          ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  Password                                                        │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ ••••••••••••                                                 ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                          [Cancel]  [Test & Add Server]           │
└─────────────────────────────────────────────────────────────────┘
```

### Server Detail Page

```
┌─────────────────────────────────────────────────────────────────┐
│  ← Servers                                                       │
│                                                                  │
│  mail-01.acme.com                                ● Connected     │
│  192.168.1.100 • ColoCrossing                                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  [Domains]  [Inboxes]  [IPs]  [Settings]        ← Tabs          │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  DOMAINS TAB                                      [+ Add Domain] │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Domain        │ DNS Status              │ Inboxes │ Action│  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ acme.com      │ ✓ SPF ✓ DKIM ✓ DMARC   │    6    │ [···] │  │
│  │ acme.io       │ ✓ SPF ✗ DKIM ✓ DMARC   │    3    │ [···] │  │
│  │ newsite.com   │ ✗ SPF ✗ DKIM ✗ DMARC   │    0    │ [···] │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Add Domain Modal

```
┌─────────────────────────────────────────────────────────────────┐
│  Add Domain                                               [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Domain Name                                                     │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ yourdomain.com                                               ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  Enter your domain name. We'll generate the DNS records you     │
│  need to add to your DNS provider.                               │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                      [Cancel]  [Add Domain]      │
└─────────────────────────────────────────────────────────────────┘
```

### DNS Records View

```
┌─────────────────────────────────────────────────────────────────┐
│  DNS Setup for acme.com                                   [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Add these records to your DNS provider, then click Verify.      │
│                                                                  │
│  ┌─ SPF Record ────────────────────────────────────────────────┐│
│  │  Type: TXT                                          ✓ Valid  ││
│  │  Host: @                                                     ││
│  │  Value:                                            [Copy]    ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ v=spf1 ip4:192.168.1.100 ~all                           │││
│  │  └─────────────────────────────────────────────────────────┘││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ DKIM Record ───────────────────────────────────────────────┐│
│  │  Type: TXT                                          ✗ Missing││
│  │  Host: smtp._domainkey                                       ││
│  │  Value:                                            [Copy]    ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNA...      │││
│  │  └─────────────────────────────────────────────────────────┘││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ DMARC Record ──────────────────────────────────────────────┐│
│  │  Type: TXT                                          ✓ Valid  ││
│  │  Host: _dmarc                                                ││
│  │  Value:                                            [Copy]    ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ v=DMARC1; p=none; rua=mailto:dmarc@acme.com             │││
│  │  └─────────────────────────────────────────────────────────┘││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│  DNS records may take up to 48 hours to propagate.               │
│                                                                  │
│                               [Close]  [Verify DNS Records]      │
└─────────────────────────────────────────────────────────────────┘
```

### Inboxes Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  INBOXES TAB                                      [+ Add Inbox]  │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Email            │ Domain   │ Status   │ Warmup  │ Action │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ john@acme.com    │ acme.com │ ● Active │ 85% ▲   │ [···]  │  │
│  │ sales@acme.com   │ acme.com │ ● Active │ 72% ▲   │ [···]  │  │
│  │ support@acme.com │ acme.com │ ◐ Warming│ 45% ↗   │ [···]  │  │
│  │ info@acme.io     │ acme.io  │ ○ Paused │ --      │ [···]  │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Inbox Detail / Credentials Modal

```
┌─────────────────────────────────────────────────────────────────┐
│  john@acme.com                                            [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Display Name                                                    │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ John Smith                                                   ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  SMTP Credentials                                    [Copy All]  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  Host: mail.acme.com                                             │
│  Port: 587                                                       │
│  Username: john@acme.com                                         │
│  Password: ••••••••••••                            [Show] [Copy] │
│  Encryption: TLS                                                 │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  IMAP Credentials                                    [Copy All]  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  Host: mail.acme.com                                             │
│  Port: 993                                                       │
│  Username: john@acme.com                                         │
│  Password: ••••••••••••                            [Show] [Copy] │
│  Encryption: SSL                                                 │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Sending Limits                                                  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  Per Hour         Per Day           Today's Usage                │
│  ┌──────────┐    ┌──────────┐      ┌──────────────────────┐     │
│  │ 30       │    │ 50       │      │ 23/50 sent today     │     │
│  └──────────┘    └──────────┘      └──────────────────────┘     │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Warmup Status                                                   │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  Provider: Instantly                               ● Enabled     │
│  Progress: Day 12 of 14                                          │
│  Inbox Rate: 85%                                                 │
│                                                                  │
│  [Disable Warmup]                                                │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│  [Test Connection]                    [Save]  [Delete Inbox]     │
└─────────────────────────────────────────────────────────────────┘
```

### Components List

**Pages:**
- `ServersPage.tsx` - Main servers list
- `ServerDetailPage.tsx` - Individual server with tabs

**Server Components:**
- `ServerCard.tsx` - Server card in list view
- `AddServerModal.tsx` - Modal for adding new server
- `ServerForm.tsx` - Form for server details
- `SmtpConfigForm.tsx` - SMTP configuration fields
- `ServerStatusBadge.tsx` - Connection status indicator

**Domain Components:**
- `DomainsList.tsx` - Table of domains
- `AddDomainModal.tsx` - Modal for adding domain
- `DnsRecordsModal.tsx` - Display DNS records to add
- `DnsStatusBadge.tsx` - SPF/DKIM/DMARC status icons
- `DnsRecordRow.tsx` - Individual DNS record with copy

**Inbox Components:**
- `InboxesList.tsx` - Table of inboxes
- `AddInboxModal.tsx` - Modal for creating inbox
- `InboxDetailModal.tsx` - Credentials and settings
- `InboxCredentials.tsx` - SMTP/IMAP credential display
- `WarmupStatusBadge.tsx` - Warmup progress indicator
- `WarmupConfigForm.tsx` - Warmup settings
- `SendingLimitsForm.tsx` - Per-inbox throttling

**IP Components:**
- `IpAddressesList.tsx` - List of IPs on server
- `AddIpModal.tsx` - Add additional IP

---

## Implementation Order

1. **Database Schema**
   - Create Prisma models for Server, IpAddress, Domain, Inbox
   - Run migration
   - Set up encryption for credentials

2. **Backend API - Servers**
   - `routes/servers.ts`
   - `controllers/servers.controller.ts`
   - `services/server.service.ts`
   - `services/smtp-test.service.ts` - Connection testing
   - `repositories/server.repository.ts`

3. **Backend API - Domains**
   - `routes/domains.ts`
   - `controllers/domains.controller.ts`
   - `services/domain.service.ts`
   - `services/dns.service.ts` - DNS record generation
   - `services/dns-verification.service.ts` - DNS lookup verification
   - `repositories/domain.repository.ts`

4. **Backend API - Inboxes**
   - `routes/inboxes.ts`
   - `controllers/inboxes.controller.ts`
   - `services/inbox.service.ts`
   - `services/inbox-generation.service.ts` - Auto-create inboxes
   - `repositories/inbox.repository.ts`

5. **Warmup Integration**
   - `integrations/instantly.ts` - Instantly API client
   - `integrations/smartlead.ts` - Smartlead API client
   - `services/warmup.service.ts` - Warmup orchestration
   - `workers/warmup-sync.worker.ts` - Sync warmup stats

6. **Frontend UI**
   - Servers list page
   - Add server modal and form
   - Server detail page with tabs
   - Domain management UI
   - DNS records display
   - Inbox management UI
   - Warmup configuration

---

## External API Integration

### Instantly API

```typescript
// Create email account in Instantly for warmup
POST https://api.instantly.ai/api/v1/account/add
{
  "email": "john@acme.com",
  "smtp_host": "mail.acme.com",
  "smtp_port": 587,
  "smtp_username": "john@acme.com",
  "smtp_password": "password",
  "imap_host": "mail.acme.com",
  "imap_port": 993,
  "imap_username": "john@acme.com",
  "imap_password": "password",
  "warmup_enabled": true,
  "daily_limit": 30
}

// Get warmup stats
GET https://api.instantly.ai/api/v1/account/warmup/stats?email=john@acme.com
```

### Smartlead API

```typescript
// Create email account
POST https://server.smartlead.ai/api/v1/email-accounts/save?api_key=xxx
{
  "from_name": "John Smith",
  "from_email": "john@acme.com",
  "smtp_host": "mail.acme.com",
  "smtp_port": 587,
  "smtp_port_type": "TLS",
  "imap_host": "mail.acme.com",
  "imap_port": 993,
  "imap_port_type": "SSL",
  "username": "john@acme.com",
  "password": "password",
  "max_email_per_day": 50
}

// Enable warmup
POST https://server.smartlead.ai/api/v1/email-accounts/{id}/warmup?api_key=xxx
{
  "warmup_enabled": true,
  "total_warmup_per_day": 30,
  "daily_rampup": 2,
  "reply_rate_percentage": 30
}
```

---

## Testing Checklist

- [ ] User can add a new server with SMTP config
- [ ] Server connection is tested before saving
- [ ] Server status updates correctly (connected/disconnected)
- [ ] User can add domain to server
- [ ] DNS records are generated correctly (SPF, DKIM, DMARC)
- [ ] DNS verification works and updates status
- [ ] Inboxes auto-generate after domain verification
- [ ] User can manually create inbox
- [ ] Inbox credentials are displayed correctly
- [ ] SMTP/IMAP connection test works
- [ ] Warmup can be enabled via Instantly
- [ ] Warmup can be enabled via Smartlead
- [ ] Warmup stats are fetched and displayed
- [ ] Sending limits can be configured per inbox
- [ ] Server can be deleted (cascades to domains/inboxes)
