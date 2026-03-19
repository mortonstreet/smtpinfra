# SMTP INFRA - Product Specification

## Objective

A multi-tenant SaaS platform for managing SMTP infrastructure on colocated servers. SMTP INFRA provides comprehensive control over email sending infrastructure including server monitoring, IP reputation management, warm-up sequencing, domain/inbox provisioning, and campaign sending with spintax support.

---

## Success Criteria

- [x] Server dashboard with health monitoring, resource metrics, and queue visibility
- [ ] SSH/Console access to servers from browser *(SSH2 backend integration exists; no browser terminal UI yet)*
- [x] API gateway for server control and automation
- [x] IP reputation tracking with blacklist monitoring
- [x] IP history tracking for acquired/used IPs
- [x] Automated warm-up sequences with seed network *(internal warmup tracking per inbox)*
- [ ] Hybrid seed network (platform + user + third-party) *(not implemented — warmup is internal only)*
- [x] Domain auto-provisioning with DNS verification
- [x] Full mailbox management (IMAP/POP)
- [x] Webhook forwarding for incoming mail
- [x] DNS verification (SPF/DKIM/DMARC)
- [x] Plain text campaign templates with spintax
- [x] CSV contact import with deduplication
- [x] Smart send distribution across IPs
- [x] Per-IP throttling and rate limiting
- [x] Domain rotation and failover handling
- [x] Scheduling and sending windows
- [x] Open/click tracking (pixel + link wrapping)
- [x] Comprehensive analytics dashboard
- [ ] Enterprise SSO (SAML/OIDC) *(better-auth email/password + OTP implemented; full SAML/OIDC not yet)*
- [x] Granular RBAC permissions
- [x] Full audit logging
- [ ] GDPR and SOC 2 compliance *(logging and RBAC in place; formal compliance features not implemented)*

---

## Feature Modules

**IMPORTANT:** Each module below is designed for independent development. Only work on ONE module per Claude session to prevent merge conflicts.

| Module | Spec Section | Owner Files | Status |
|--------|--------------|-------------|--------|
| Servers | [1. Server Management](#1-server-management) | `app/dashboard/servers/*`, `components/servers/*` | ✅ Done *(SSH terminal UI missing)* |
| IPs | [2. IP Reputation](#2-ip-reputation-management) | `app/dashboard/reputation/*`, `components/reputation/*` | ✅ Done |
| Domains | [3. Domain & Inbox](#3-domain--inbox-management) | `app/dashboard/domains/*`, `app/dashboard/mailboxes/*` | ✅ Done |
| Sequences | [4. Warm-up Sequencer](#4-warm-up-sequencer) | `app/dashboard/reputation/warmup/*`, `components/mailboxes/*` | ✅ Done *(external seed network missing)* |
| Campaigns | [5. Campaign Sending](#5-campaign-sending) | `app/dashboard/campaigns/*`, `components/campaigns/*` | ✅ Done |
| Analytics | [6. Analytics](#6-tracking--analytics) | `app/dashboard/*` (dashboard), `campaigns/[id]` | ✅ Done |
| Settings | [7. Settings & Admin](#7-settings--admin) | `app/dashboard/settings/*`, `components/settings/*` | ✅ Done *(SAML/OIDC SSO missing)* |
| Lists | Contact Lists & Leads | `app/dashboard/lists/*`, `components/lists/*` | ✅ Done |
| Unibox | Unified Inbox | `app/dashboard/unibox/*`, `components/unibox/*` | ✅ Done *(not in original spec — added feature)* |
| Logs | System Logging | `app/dashboard/logs/*`, `components/logs/*` | ✅ Done *(not in original spec — added feature)* |

---

## Architecture

### System Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      FRONTEND (Vercel)                           │
│                      Next.js + React                             │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌───────────┐       │
│  │  Servers  │ │    IPs    │ │  Domains  │ │ Campaigns │       │
│  │ Dashboard │ │ Reputation│ │  Inboxes  │ │  Builder  │       │
│  └─────┬─────┘ └─────┬─────┘ └─────┬─────┘ └─────┬─────┘       │
│        └─────────────┼─────────────┼─────────────┘              │
│                      │             │                             │
│              ┌───────▼─────────────▼───────┐                    │
│              │       API Client            │                    │
│              └─────────────┬───────────────┘                    │
└────────────────────────────┼────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                      BACKEND (Railway)                           │
│                      Express + Node.js                           │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌───────────┐       │
│  │   Auth    │ │  Server   │ │ Blacklist │ │  Sending  │       │
│  │ SSO/OIDC  │ │   Mgmt    │ │   APIs    │ │  Workers  │       │
│  └───────────┘ └───────────┘ └───────────┘ └───────────┘       │
│                      │                                           │
│              ┌───────▼───────────┐                              │
│              │  Business Logic   │                              │
│              │ Services/Repos    │                              │
│              └───────┬───────────┘                              │
└──────────────────────┼──────────────────────────────────────────┘
                       │
       ┌───────────────┼───────────────┐
       ▼               ▼               ▼
┌───────────┐   ┌───────────┐   ┌─────────────────┐
│ PostgreSQL│   │   Redis   │   │   Colo Servers  │
│ (Supabase)│   │ (Upstash) │   │  (Ubuntu 24.04) │
└───────────┘   └───────────┘   └─────────────────┘
```

### Tech Stack

| Layer | Technology | Hosting |
|-------|------------|---------|
| Frontend | Next.js 14+ (App Router), React, Tailwind, shadcn/ui | Vercel |
| Backend | Express.js, Node.js, TypeScript | Railway |
| Database | PostgreSQL | Supabase |
| Cache/Queue | Redis | Upstash |
| Auth | Enterprise SSO (SAML/OIDC) | Self-hosted |
| DNS APIs | Cloudflare, Route53 | Third-party |
| Blacklist APIs | MXToolbox, Spamhaus, Barracuda | Third-party |

---

## 1. Server Management

### Overview
Manage colocated Ubuntu 24.04 servers running SMTP services. Manual server setup with platform handling monitoring and orchestration.

### Features

**Server Dashboard**
```
┌─────────────────────────────────────────────────────────────────┐
│  SERVERS                                          [+ Add Server] │
├─────────────────────────────────────────────────────────────────┤
│  ┌──────────────────────┐  ┌──────────────────────┐            │
│  │ mail-01.example.com  │  │ mail-02.example.com  │            │
│  │ ● Healthy            │  │ ○ Degraded           │            │
│  │                      │  │                      │            │
│  │ CPU: ████░░ 67%      │  │ CPU: █████░ 89%      │            │
│  │ RAM: ███░░░ 45%      │  │ RAM: ████░░ 72%      │            │
│  │ Disk: ██░░░░ 32%     │  │ Disk: ███░░░ 58%     │            │
│  │ Queue: 1,234         │  │ Queue: 8,921         │            │
│  │                      │  │                      │            │
│  │ [SSH] [Details]      │  │ [SSH] [Details]      │            │
│  └──────────────────────┘  └──────────────────────┘            │
└─────────────────────────────────────────────────────────────────┘
```

**Server Detail View**
- Real-time metrics (CPU, memory, disk, network)
- Mail queue depth and throughput
- Recent logs viewer
- Associated IPs list
- SSH console access
- Server configuration

**SSH Console**
- In-browser terminal via WebSocket
- Secure connection through backend proxy
- Session logging for audit
- Configurable timeout

### Server States
| State | Indicator | Description |
|-------|-----------|-------------|
| Healthy | ● Green | All metrics normal |
| Degraded | ○ Yellow | Some metrics elevated |
| Critical | ◉ Red | Immediate attention needed |
| Offline | ○ Gray | Not responding |

---

## 2. IP Reputation Management

### Overview
Track IP addresses used for sending, monitor blacklist status, and maintain history for acquired/used IPs.

### Features

**IP List View**
```
┌─────────────────────────────────────────────────────────────────┐
│  IP ADDRESSES                                        [+ Add IP]  │
├─────────────────────────────────────────────────────────────────┤
│  IP Address      │ Server     │ Status   │ Rep Score │ Actions  │
│  ─────────────────────────────────────────────────────────────  │
│  192.168.1.10    │ mail-01    │ ● Clean  │ 95/100    │ [View]   │
│  192.168.1.11    │ mail-01    │ ○ Listed │ 45/100    │ [View]   │
│  192.168.1.12    │ mail-02    │ ● Clean  │ 88/100    │ [View]   │
│  192.168.1.13    │ mail-02    │ ● Clean  │ 92/100    │ [View]   │
└─────────────────────────────────────────────────────────────────┘
```

**IP Detail View**
- Reputation score (0-100)
- Blacklist status across providers
- Historical reputation graph
- Sending volume and delivery rates
- Associated domains
- Blacklist check history

**Blacklist Monitoring**
- Automated checks against:
  - Spamhaus (SBL, XBL, PBL)
  - Barracuda
  - SORBS
  - SpamCop
  - MXToolbox aggregated
- Alert notifications on new listings
- IP history preserved for acquired IPs

### IP States
| State | Indicator | Description |
|-------|-----------|-------------|
| Clean | ● Green | Not on any blacklists |
| Listed | ○ Red | On one or more blacklists |
| Warming | ◐ Blue | In warm-up sequence |
| Paused | ○ Gray | Sending paused |

---

## 3. Domain & Inbox Management

### Overview
Provision and manage domains for email sending, with full DNS verification and IMAP/POP mailbox support.

### Features

**Domain List View**
```
┌─────────────────────────────────────────────────────────────────┐
│  DOMAINS                                          [+ Add Domain] │
├─────────────────────────────────────────────────────────────────┤
│  Domain           │ DNS Status      │ Inboxes │ Actions         │
│  ─────────────────────────────────────────────────────────────  │
│  example.com      │ ✓ SPF ✓ DKIM ✓ DMARC │ 12  │ [Verify] [View]│
│  acme.io          │ ✓ SPF ✗ DKIM ✓ DMARC │ 5   │ [Verify] [View]│
│  newdomain.com    │ ✗ SPF ✗ DKIM ✗ DMARC │ 0   │ [Verify] [View]│
└─────────────────────────────────────────────────────────────────┘
```

**Domain Detail View**
- DNS record status (SPF, DKIM, DMARC)
- Required DNS records for copy
- Verification button
- Inbox list
- Sending statistics

**DNS Verification**
- Check SPF record exists and is valid
- Check DKIM selector and signature
- Check DMARC policy
- Generate required records for user to add
- Re-verification on demand

**Inbox Management**
```
┌─────────────────────────────────────────────────────────────────┐
│  INBOXES - example.com                            [+ Add Inbox]  │
├─────────────────────────────────────────────────────────────────┤
│  Address                  │ Status  │ Last Activity │ Actions   │
│  ─────────────────────────────────────────────────────────────  │
│  sales@example.com        │ Active  │ 2 min ago     │ [Config]  │
│  support@example.com      │ Active  │ 15 min ago    │ [Config]  │
│  noreply@example.com      │ Active  │ 1 hour ago    │ [Config]  │
└─────────────────────────────────────────────────────────────────┘
```

**Inbox Features**
- Full mailbox with IMAP/POP access
- Credential management
- Webhook forwarding for incoming mail
- Auto-provisioning on servers

---

## 4. Warm-up Sequencer

### Overview
Automated IP warm-up using seed list networks. Hybrid approach combining platform seeds, user seeds, and third-party integration.

### Features

**Sequence List View**
```
┌─────────────────────────────────────────────────────────────────┐
│  WARM-UP SEQUENCES                              [+ New Sequence] │
├─────────────────────────────────────────────────────────────────┤
│  Name              │ IP(s)        │ Day  │ Progress │ Status    │
│  ─────────────────────────────────────────────────────────────  │
│  Q1 New IPs        │ 192.168.1.10 │ 12   │ ████░░   │ Running   │
│  Acme Warm-up      │ 192.168.1.11 │ 7    │ ██░░░░   │ Running   │
│  Test Sequence     │ 192.168.1.12 │ 30   │ ██████   │ Complete  │
└─────────────────────────────────────────────────────────────────┘
```

**Sequence Configuration**
- Target IP(s)
- Duration (days)
- Daily volume progression
- Seed list selection
- Schedule (time windows)

**Seed Network**
```
┌─────────────────────────────────────────────────────────────────┐
│  SEED NETWORK                                                    │
├─────────────────────────────────────────────────────────────────┤
│  Source          │ Seeds  │ Providers              │ Status     │
│  ─────────────────────────────────────────────────────────────  │
│  Platform Seeds  │ 500    │ Gmail, Outlook, Yahoo  │ Active     │
│  User Seeds      │ 125    │ Mixed                  │ Active     │
│  Third-Party     │ 1,000  │ WarmupInbox            │ Connected  │
└─────────────────────────────────────────────────────────────────┘
```

**Warm-up Execution**
- Automated sending to seed network
- Engagement tracking (opens from seeds)
- Volume progression management
- Automatic pause on issues

### Sequence States
| State | Description |
|-------|-------------|
| Draft | Created but not started |
| Running | Actively sending warm-up emails |
| Paused | Temporarily stopped |
| Complete | Finished warm-up period |
| Failed | Stopped due to errors |

---

## 5. Campaign Sending

### Overview
Send email campaigns with plain text templates, spintax support, and smart distribution across IPs.

### Features

**Campaign List View**
```
┌─────────────────────────────────────────────────────────────────┐
│  CAMPAIGNS                                      [+ New Campaign] │
├─────────────────────────────────────────────────────────────────┤
│  Name              │ Recipients │ Sent   │ Opens │ Status       │
│  ─────────────────────────────────────────────────────────────  │
│  January Outreach  │ 5,000      │ 4,892  │ 23.4% │ Completed    │
│  Product Launch    │ 10,000     │ 2,341  │ --    │ Sending      │
│  Re-engagement     │ 3,500      │ 0      │ --    │ Scheduled    │
└─────────────────────────────────────────────────────────────────┘
```

**Campaign Builder**
```
┌─────────────────────────────────────────────────────────────────┐
│  NEW CAMPAIGN                                                    │
├─────────────────────────────────────────────────────────────────┤
│  Name: [________________________]                                │
│                                                                  │
│  From: [sales@example.com     ▼]                                │
│  Reply-To: [replies@example.com  ]                              │
│                                                                  │
│  Subject: [________________________]                             │
│                                                                  │
│  ┌─ Template ─────────────────────────────────────────────────┐ │
│  │ {Hi|Hello|Hey} {{first_name}},                             │ │
│  │                                                             │ │
│  │ {I wanted to reach out|I'm contacting you} about...        │ │
│  │                                                             │ │
│  │ {Best|Thanks|Cheers},                                       │ │
│  │ {{sender_name}}                                             │ │
│  └─────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  Spintax Preview: [Refresh]                                      │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │ Hi John,                                                    │ │
│  │                                                             │ │
│  │ I wanted to reach out about...                             │ │
│  │                                                             │ │
│  │ Best,                                                       │ │
│  │ Sarah                                                       │ │
│  └─────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  Contact List: [Upload CSV] or [Select List ▼]                  │
│                                                                  │
│  [Configure Send Settings]              [Save Draft] [Schedule]  │
└─────────────────────────────────────────────────────────────────┘
```

**Spintax Syntax**
- `{option1|option2|option3}` - Random selection
- `{{field_name}}` - Merge field from contact

**Send Settings**
```
┌─────────────────────────────────────────────────────────────────┐
│  SEND SETTINGS                                                   │
├─────────────────────────────────────────────────────────────────┤
│  Distribution                                                    │
│  ○ Single IP: [192.168.1.10 ▼]                                  │
│  ● Smart Distribution (recommended)                              │
│    Uses: IP reputation, warmth, daily limits                    │
│                                                                  │
│  Throttling                                                      │
│  Per-IP Limit: [50] emails/hour                                 │
│  Total Daily: [5000] emails                                     │
│                                                                  │
│  Schedule                                                        │
│  ○ Send Immediately                                             │
│  ● Schedule: [2026-01-20] [09:00] - [17:00] [PST ▼]            │
│                                                                  │
│  Sending Days                                                    │
│  [✓] Mon [✓] Tue [✓] Wed [✓] Thu [✓] Fri [ ] Sat [ ] Sun       │
│                                                                  │
│  Advanced                                                        │
│  [✓] Enable domain rotation                                     │
│  [✓] Auto-failover on IP issues                                │
│  [ ] Track opens                                                │
│  [ ] Track clicks                                               │
└─────────────────────────────────────────────────────────────────┘
```

**CSV Import**
- Drag-and-drop upload
- Column mapping
- Deduplication
- Required: `email`
- Optional: `first_name`, `last_name`, `company`, custom fields

---

## 6. Tracking & Analytics

### Overview
Comprehensive analytics covering campaign performance, infrastructure health, and deliverability trends.

### Features

**Dashboard Overview**
```
┌─────────────────────────────────────────────────────────────────┐
│  ANALYTICS                     [Today ▼] [This Week] [Custom]   │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌────────────┐│
│  │   12,456    │ │    89.2%    │ │    23.4%    │ │   0.12%    ││
│  │ Emails Sent │ │  Delivered  │ │   Opened    │ │  Bounced   ││
│  └─────────────┘ └─────────────┘ └─────────────┘ └────────────┘│
│                                                                  │
│  ┌─ Sends Over Time ──────────────────────────────────────────┐ │
│  │     ▃▅█▆▄▂▃▅▆█▇▅▃▂▄▆█▇▅▃▄▅▆▇█▆▄▃▂                        │ │
│  │  Jan 1              Jan 8             Jan 15               │ │
│  └─────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  ┌─ Server Health ─────────────┐ ┌─ IP Status ─────────────────┐│
│  │ mail-01: ● Healthy          │ │ 4/5 IPs Clean               ││
│  │ mail-02: ○ Degraded         │ │ 1 IP Listed (Spamhaus)      ││
│  │ mail-03: ● Healthy          │ │                             ││
│  └─────────────────────────────┘ └─────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

**Campaign Analytics**
- Sent, delivered, bounced counts
- Open rate (pixel tracking)
- Click rate (link wrapping)
- Bounce categorization (hard/soft)
- Complaint tracking

**Infrastructure Analytics**
- Server uptime percentage
- Queue depth over time
- Throughput metrics
- Resource utilization trends

**Deliverability Analytics**
- IP reputation scores over time
- Blacklist incidents history
- Delivery rate by provider
- Warm-up progress tracking

---

## 7. Settings & Admin

### Overview
Organization settings, user management, SSO configuration, and billing.

### Features

**Organization Settings**
- Company name and details
- Default sending settings
- Data retention policies
- API key management

**User Management**
```
┌─────────────────────────────────────────────────────────────────┐
│  TEAM MEMBERS                                   [+ Invite User]  │
├─────────────────────────────────────────────────────────────────┤
│  Name              │ Email              │ Role   │ Last Active  │
│  ─────────────────────────────────────────────────────────────  │
│  Sarah Admin       │ sarah@acme.com     │ Admin  │ Just now     │
│  John Marketer     │ john@acme.com      │ User   │ 2 hours ago  │
│  Mike Analyst      │ mike@acme.com      │ Viewer │ Yesterday    │
└─────────────────────────────────────────────────────────────────┘
```

**Roles & Permissions**
| Role | Servers | IPs | Domains | Campaigns | Settings |
|------|---------|-----|---------|-----------|----------|
| Admin | Full | Full | Full | Full | Full |
| User | View | View | Full | Full | View |
| Viewer | View | View | View | View | None |

**SSO Configuration**
- SAML 2.0 setup
- OIDC setup
- Identity provider configuration
- Attribute mapping

**Billing**
- Current plan display
- Usage metrics (emails, inboxes, servers)
- Upgrade/downgrade options
- Invoice history

---

## Core Data Structures

### TypeScript Interfaces

```typescript
// Tenant (Organization)
interface Tenant {
  id: string;
  name: string;
  slug: string;
  plan: "starter" | "pro" | "enterprise";
  settings: TenantSettings;
  createdAt: Date;
  updatedAt: Date;
}

interface TenantSettings {
  defaultThrottlePerIp: number;
  defaultSendingWindow: { start: string; end: string };
  dataRetentionDays: number;
  enabledFeatures: string[];
}

// User
interface User {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: "admin" | "user" | "viewer";
  ssoId?: string;
  lastActiveAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Server
interface Server {
  id: string;
  tenantId: string;
  hostname: string;
  ipAddress: string;
  status: "healthy" | "degraded" | "critical" | "offline";
  metrics?: ServerMetrics;
  sshConfig?: SSHConfig;
  createdAt: Date;
  updatedAt: Date;
}

interface ServerMetrics {
  cpuPercent: number;
  memoryPercent: number;
  diskPercent: number;
  queueDepth: number;
  throughput: number;
  lastCheckedAt: Date;
}

// IP Address
interface IPAddress {
  id: string;
  tenantId: string;
  serverId: string;
  address: string;
  status: "clean" | "listed" | "warming" | "paused";
  reputationScore: number;
  isAcquired: boolean;
  acquiredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface IPReputationHistory {
  id: string;
  ipId: string;
  score: number;
  blacklistStatus: BlacklistCheck[];
  recordedAt: Date;
}

interface BlacklistCheck {
  provider: string;
  listed: boolean;
  listType?: string;
  checkedAt: Date;
}

// Domain
interface Domain {
  id: string;
  tenantId: string;
  name: string;
  dnsStatus: DNSStatus;
  verifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface DNSStatus {
  spf: { valid: boolean; record?: string };
  dkim: { valid: boolean; selector?: string };
  dmarc: { valid: boolean; policy?: string };
  lastCheckedAt: Date;
}

// Inbox
interface Inbox {
  id: string;
  tenantId: string;
  domainId: string;
  address: string;
  serverId: string;
  imapEnabled: boolean;
  webhookUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

// Warm-up Sequence
interface Sequence {
  id: string;
  tenantId: string;
  name: string;
  ipIds: string[];
  status: "draft" | "running" | "paused" | "complete" | "failed";
  durationDays: number;
  currentDay: number;
  dailyVolume: number[];
  seedListIds: string[];
  schedule?: SequenceSchedule;
  startedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface SequenceSchedule {
  sendingWindow: { start: string; end: string };
  sendingDays: number[]; // 0-6 (Sun-Sat)
  timezone: string;
}

// Seed List
interface SeedList {
  id: string;
  tenantId: string;
  name: string;
  source: "platform" | "user" | "third_party";
  provider?: string;
  seedCount: number;
  createdAt: Date;
  updatedAt: Date;
}

// Campaign
interface Campaign {
  id: string;
  tenantId: string;
  name: string;
  status: "draft" | "scheduled" | "sending" | "paused" | "completed" | "failed";
  fromInboxId: string;
  replyToAddress?: string;
  subject: string;
  templateId: string;
  contactListId: string;
  sendSettings: SendSettings;
  stats?: CampaignStats;
  scheduledAt?: Date;
  startedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface SendSettings {
  distribution: "single_ip" | "smart";
  selectedIpId?: string;
  throttlePerIp: number;
  dailyLimit: number;
  sendingWindow?: { start: string; end: string };
  sendingDays?: number[];
  timezone?: string;
  enableDomainRotation: boolean;
  enableFailover: boolean;
  trackOpens: boolean;
  trackClicks: boolean;
}

interface CampaignStats {
  totalRecipients: number;
  sent: number;
  delivered: number;
  bounced: number;
  opened: number;
  clicked: number;
}

// Template
interface Template {
  id: string;
  tenantId: string;
  name: string;
  content: string; // Plain text with spintax
  mergeFields: string[];
  createdAt: Date;
  updatedAt: Date;
}

// Contact List
interface ContactList {
  id: string;
  tenantId: string;
  name: string;
  contactCount: number;
  importedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Contact
interface Contact {
  id: string;
  tenantId: string;
  listId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  company?: string;
  customFields: Record<string, string>;
  createdAt: Date;
}

// Email (sent message)
interface Email {
  id: string;
  tenantId: string;
  campaignId?: string;
  sequenceId?: string;
  contactId: string;
  fromInboxId: string;
  toAddress: string;
  ipId: string;
  subject: string;
  status: "queued" | "sent" | "delivered" | "bounced" | "failed";
  bounceType?: "hard" | "soft";
  sentAt?: Date;
  deliveredAt?: Date;
  createdAt: Date;
}

// Email Event
interface EmailEvent {
  id: string;
  emailId: string;
  type: "open" | "click" | "bounce" | "complaint";
  metadata?: Record<string, any>;
  occurredAt: Date;
}

// Audit Log
interface AuditLog {
  id: string;
  tenantId: string;
  userId: string;
  action: string;
  resource: string;
  resourceId: string;
  details: Record<string, any>;
  ipAddress: string;
  createdAt: Date;
}
```

---

## Database Schema (SQL)

```sql
-- Tenants
CREATE TABLE tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(100) UNIQUE NOT NULL,
  plan VARCHAR(50) DEFAULT 'starter',
  settings JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Users
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  name VARCHAR(255) NOT NULL,
  role VARCHAR(50) DEFAULT 'user',
  sso_id VARCHAR(255),
  last_active_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, email)
);

-- Servers
CREATE TABLE servers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  hostname VARCHAR(255) NOT NULL,
  ip_address VARCHAR(50) NOT NULL,
  status VARCHAR(50) DEFAULT 'offline',
  metrics JSONB DEFAULT '{}',
  ssh_config JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- IP Addresses
CREATE TABLE ip_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  server_id UUID REFERENCES servers(id) ON DELETE CASCADE,
  address VARCHAR(50) NOT NULL,
  status VARCHAR(50) DEFAULT 'clean',
  reputation_score INTEGER DEFAULT 100,
  is_acquired BOOLEAN DEFAULT false,
  acquired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, address)
);

-- IP Reputation History
CREATE TABLE ip_reputation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_id UUID REFERENCES ip_addresses(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  blacklist_status JSONB DEFAULT '[]',
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);

-- Domains
CREATE TABLE domains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  dns_status JSONB DEFAULT '{}',
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, name)
);

-- Inboxes
CREATE TABLE inboxes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  domain_id UUID REFERENCES domains(id) ON DELETE CASCADE,
  server_id UUID REFERENCES servers(id) ON DELETE CASCADE,
  address VARCHAR(255) NOT NULL,
  imap_enabled BOOLEAN DEFAULT true,
  webhook_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(tenant_id, address)
);

-- Seed Lists
CREATE TABLE seed_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  source VARCHAR(50) NOT NULL,
  provider VARCHAR(100),
  seed_count INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Sequences (Warm-up)
CREATE TABLE sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  ip_ids UUID[] NOT NULL,
  status VARCHAR(50) DEFAULT 'draft',
  duration_days INTEGER NOT NULL,
  current_day INTEGER DEFAULT 0,
  daily_volume INTEGER[] DEFAULT '{}',
  seed_list_ids UUID[] DEFAULT '{}',
  schedule JSONB,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Templates
CREATE TABLE templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  merge_fields TEXT[] DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Contact Lists
CREATE TABLE contact_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  contact_count INTEGER DEFAULT 0,
  imported_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Contacts
CREATE TABLE contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  list_id UUID REFERENCES contact_lists(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  first_name VARCHAR(255),
  last_name VARCHAR(255),
  company VARCHAR(255),
  custom_fields JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Campaigns
CREATE TABLE campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  status VARCHAR(50) DEFAULT 'draft',
  from_inbox_id UUID REFERENCES inboxes(id),
  reply_to_address VARCHAR(255),
  subject VARCHAR(500) NOT NULL,
  template_id UUID REFERENCES templates(id),
  contact_list_id UUID REFERENCES contact_lists(id),
  send_settings JSONB DEFAULT '{}',
  stats JSONB DEFAULT '{}',
  scheduled_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Emails (sent messages)
CREATE TABLE emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  campaign_id UUID REFERENCES campaigns(id),
  sequence_id UUID REFERENCES sequences(id),
  contact_id UUID REFERENCES contacts(id),
  from_inbox_id UUID REFERENCES inboxes(id),
  to_address VARCHAR(255) NOT NULL,
  ip_id UUID REFERENCES ip_addresses(id),
  subject VARCHAR(500) NOT NULL,
  status VARCHAR(50) DEFAULT 'queued',
  bounce_type VARCHAR(50),
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Email Events
CREATE TABLE email_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id UUID REFERENCES emails(id) ON DELETE CASCADE,
  type VARCHAR(50) NOT NULL,
  metadata JSONB DEFAULT '{}',
  occurred_at TIMESTAMPTZ DEFAULT NOW()
);

-- Audit Logs
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id),
  action VARCHAR(100) NOT NULL,
  resource VARCHAR(100) NOT NULL,
  resource_id UUID,
  details JSONB DEFAULT '{}',
  ip_address VARCHAR(50),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_users_tenant ON users(tenant_id);
CREATE INDEX idx_users_sso ON users(sso_id);
CREATE INDEX idx_servers_tenant ON servers(tenant_id);
CREATE INDEX idx_ip_addresses_tenant ON ip_addresses(tenant_id);
CREATE INDEX idx_ip_addresses_server ON ip_addresses(server_id);
CREATE INDEX idx_ip_reputation_ip ON ip_reputation_history(ip_id);
CREATE INDEX idx_ip_reputation_recorded ON ip_reputation_history(recorded_at);
CREATE INDEX idx_domains_tenant ON domains(tenant_id);
CREATE INDEX idx_inboxes_tenant ON inboxes(tenant_id);
CREATE INDEX idx_inboxes_domain ON inboxes(domain_id);
CREATE INDEX idx_sequences_tenant ON sequences(tenant_id);
CREATE INDEX idx_templates_tenant ON templates(tenant_id);
CREATE INDEX idx_contact_lists_tenant ON contact_lists(tenant_id);
CREATE INDEX idx_contacts_tenant ON contacts(tenant_id);
CREATE INDEX idx_contacts_list ON contacts(list_id);
CREATE INDEX idx_contacts_email ON contacts(tenant_id, email);
CREATE INDEX idx_campaigns_tenant ON campaigns(tenant_id);
CREATE INDEX idx_campaigns_status ON campaigns(status);
CREATE INDEX idx_emails_tenant ON emails(tenant_id);
CREATE INDEX idx_emails_campaign ON emails(campaign_id);
CREATE INDEX idx_emails_sequence ON emails(sequence_id);
CREATE INDEX idx_emails_status ON emails(status);
CREATE INDEX idx_emails_sent ON emails(sent_at);
CREATE INDEX idx_email_events_email ON email_events(email_id);
CREATE INDEX idx_email_events_type ON email_events(type);
CREATE INDEX idx_audit_logs_tenant ON audit_logs(tenant_id);
CREATE INDEX idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at);
```

---

## Entity Relationship Diagram

```
┌─────────────┐       ┌─────────────┐       ┌─────────────┐
│   Tenant    │───┬───│    User     │       │  AuditLog   │
└─────────────┘   │   └─────────────┘       └─────────────┘
      │           │           │                    │
      │           │           └────────────────────┘
      │           │
      ├───────────┼─────────────┬─────────────────────────┐
      │           │             │                         │
      ▼           ▼             ▼                         ▼
┌─────────────┐ ┌─────────────┐ ┌─────────────┐   ┌─────────────┐
│   Server    │ │   Domain    │ │  SeedList   │   │  Template   │
└─────────────┘ └─────────────┘ └─────────────┘   └─────────────┘
      │               │               │                   │
      │               │               │                   │
      ▼               ▼               ▼                   │
┌─────────────┐ ┌─────────────┐ ┌─────────────┐          │
│  IPAddress  │ │   Inbox     │ │  Sequence   │          │
└─────────────┘ └─────────────┘ └─────────────┘          │
      │               │               │                   │
      │               │               │                   │
      ▼               │               │                   ▼
┌─────────────┐       │               │           ┌─────────────┐
│ IPRepHistory│       │               │           │ ContactList │
└─────────────┘       │               │           └─────────────┘
                      │               │                   │
                      │               │                   │
                      ▼               ▼                   ▼
                ┌─────────────────────────────┐   ┌─────────────┐
                │         Campaign            │   │   Contact   │
                └─────────────────────────────┘   └─────────────┘
                              │                         │
                              │                         │
                              ▼                         │
                        ┌───────────────────────────────┘
                        │
                        ▼
                  ┌─────────────┐
                  │    Email    │
                  └─────────────┘
                        │
                        │
                        ▼
                  ┌─────────────┐
                  │ EmailEvent  │
                  └─────────────┘
```

---

## API Endpoints

### Authentication
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/auth/sso/login` | Initiate SSO login |
| POST | `/api/v1/auth/sso/callback` | SSO callback handler |
| POST | `/api/v1/auth/logout` | Logout current session |
| GET | `/api/v1/auth/session` | Get current session |

### Servers
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/servers` | List all servers |
| POST | `/api/v1/servers` | Register new server |
| GET | `/api/v1/servers/:id` | Get server details |
| PATCH | `/api/v1/servers/:id` | Update server |
| DELETE | `/api/v1/servers/:id` | Remove server |
| GET | `/api/v1/servers/:id/health` | Get server health metrics |
| POST | `/api/v1/servers/:id/ssh` | Create SSH session |

### IP Addresses
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/ips` | List all IPs |
| POST | `/api/v1/ips` | Add new IP |
| GET | `/api/v1/ips/:id` | Get IP details |
| PATCH | `/api/v1/ips/:id` | Update IP |
| DELETE | `/api/v1/ips/:id` | Remove IP |
| GET | `/api/v1/ips/:id/history` | Get IP reputation history |
| POST | `/api/v1/ips/:id/check` | Trigger blacklist check |

### Domains
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/domains` | List all domains |
| POST | `/api/v1/domains` | Add new domain |
| GET | `/api/v1/domains/:id` | Get domain details |
| PATCH | `/api/v1/domains/:id` | Update domain |
| DELETE | `/api/v1/domains/:id` | Remove domain |
| POST | `/api/v1/domains/:id/verify` | Verify DNS records |
| GET | `/api/v1/domains/:id/records` | Get required DNS records |

### Inboxes
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/inboxes` | List all inboxes |
| POST | `/api/v1/inboxes` | Create new inbox |
| GET | `/api/v1/inboxes/:id` | Get inbox details |
| PATCH | `/api/v1/inboxes/:id` | Update inbox |
| DELETE | `/api/v1/inboxes/:id` | Delete inbox |
| POST | `/api/v1/inboxes/:id/credentials` | Regenerate credentials |

### Sequences (Warm-up)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/sequences` | List all sequences |
| POST | `/api/v1/sequences` | Create new sequence |
| GET | `/api/v1/sequences/:id` | Get sequence details |
| PATCH | `/api/v1/sequences/:id` | Update sequence |
| DELETE | `/api/v1/sequences/:id` | Delete sequence |
| POST | `/api/v1/sequences/:id/start` | Start sequence |
| POST | `/api/v1/sequences/:id/pause` | Pause sequence |
| POST | `/api/v1/sequences/:id/resume` | Resume sequence |

### Seed Lists
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/seed-lists` | List all seed lists |
| POST | `/api/v1/seed-lists` | Create seed list |
| GET | `/api/v1/seed-lists/:id` | Get seed list details |
| DELETE | `/api/v1/seed-lists/:id` | Delete seed list |
| POST | `/api/v1/seed-lists/import` | Import user seeds |

### Templates
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/templates` | List all templates |
| POST | `/api/v1/templates` | Create template |
| GET | `/api/v1/templates/:id` | Get template details |
| PATCH | `/api/v1/templates/:id` | Update template |
| DELETE | `/api/v1/templates/:id` | Delete template |
| POST | `/api/v1/templates/:id/preview` | Preview with sample data |

### Contact Lists
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/contact-lists` | List all contact lists |
| POST | `/api/v1/contact-lists` | Create contact list |
| GET | `/api/v1/contact-lists/:id` | Get contact list details |
| DELETE | `/api/v1/contact-lists/:id` | Delete contact list |
| POST | `/api/v1/contact-lists/:id/import` | Import CSV contacts |
| GET | `/api/v1/contact-lists/:id/contacts` | List contacts in list |

### Campaigns
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/campaigns` | List all campaigns |
| POST | `/api/v1/campaigns` | Create campaign |
| GET | `/api/v1/campaigns/:id` | Get campaign details |
| PATCH | `/api/v1/campaigns/:id` | Update campaign |
| DELETE | `/api/v1/campaigns/:id` | Delete campaign |
| POST | `/api/v1/campaigns/:id/send` | Start sending |
| POST | `/api/v1/campaigns/:id/pause` | Pause sending |
| POST | `/api/v1/campaigns/:id/resume` | Resume sending |
| GET | `/api/v1/campaigns/:id/stats` | Get campaign statistics |

### Analytics
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/analytics/overview` | Get overview metrics |
| GET | `/api/v1/analytics/campaigns` | Get campaign metrics |
| GET | `/api/v1/analytics/servers` | Get server metrics |
| GET | `/api/v1/analytics/ips` | Get IP metrics |
| GET | `/api/v1/analytics/deliverability` | Get deliverability trends |

### Settings
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/settings` | Get tenant settings |
| PATCH | `/api/v1/settings` | Update tenant settings |
| GET | `/api/v1/settings/users` | List team members |
| POST | `/api/v1/settings/users/invite` | Invite user |
| PATCH | `/api/v1/settings/users/:id` | Update user role |
| DELETE | `/api/v1/settings/users/:id` | Remove user |
| GET | `/api/v1/settings/sso` | Get SSO configuration |
| PATCH | `/api/v1/settings/sso` | Update SSO configuration |
| GET | `/api/v1/settings/api-keys` | List API keys |
| POST | `/api/v1/settings/api-keys` | Create API key |
| DELETE | `/api/v1/settings/api-keys/:id` | Revoke API key |

### Webhooks (Internal)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/webhooks/tracking/open` | Track email open |
| GET | `/api/v1/webhooks/tracking/click` | Track email click |
| POST | `/api/v1/webhooks/mail/incoming` | Handle incoming mail |
| POST | `/api/v1/webhooks/mail/bounce` | Handle bounce notification |

---

## Compliance

### GDPR Requirements
- Data export endpoint for user data
- Right to deletion with cascading deletes
- Consent tracking for contacts
- Data processing agreement templates
- Cookie consent management

### SOC 2 Requirements
- Audit logging for all user actions
- Access control with RBAC
- Encryption at rest (database)
- Encryption in transit (TLS)
- Regular access reviews (admin tools)
- Incident response procedures

### Data Retention
- Configurable retention per tenant
- Automatic purge of old data
- Archive before deletion option
- Compliance reporting

---

## Billing Model

### Hybrid Pricing
Base subscription plus usage overage charges.

**Starter Plan: $49/month**
- 1 server
- 3 IPs
- 5 domains
- 10,000 emails/month
- Basic analytics

**Pro Plan: $149/month**
- 5 servers
- 15 IPs
- 25 domains
- 100,000 emails/month
- Full analytics
- Priority support

**Enterprise: Custom**
- Unlimited servers
- Unlimited IPs
- Unlimited domains
- Custom email volume
- Dedicated support
- SLA guarantees

**Overage Charges:**
- Additional servers: $20/server/month
- Additional IPs: $5/IP/month
- Additional emails: $0.50/1000 emails

---

## Implementation Phases

### Phase 1: Foundation ✅ Complete
- Project scaffolding (Next.js, Express, Prisma)
- Database schema and migrations
- Basic authentication (better-auth email/password + OTP)
- Multi-tenant data model (Organization/Member)
- Basic UI shell with navigation

### Phase 2: Server Management ✅ Complete
- Server CRUD operations
- Health monitoring integration
- Metrics collection worker
- Server dashboard UI
- SSH backend integration (ssh2)
- ⚠️ **Remaining:** In-browser SSH terminal UI

### Phase 3: IP Management ✅ Complete
- IP CRUD operations
- Blacklist DNS-based checks
- Reputation scoring service
- IP history tracking
- Reputation monitoring worker
- Alerting (ReputationAlert model + Pusher notifications)

### Phase 4: Domain & Inbox ✅ Complete
- Domain CRUD + DNS verification (SPF/DKIM/DMARC)
- Inbox provisioning (provision.service.ts)
- IMAP configuration and polling worker
- Webhook forwarding for incoming mail
- Daily inbox stats and issue tracking

### Phase 5: Warm-up Sequencer ✅ Complete *(partial)*
- Per-inbox warmup configuration and toggle
- Warmup stats tracking (WarmupStats model)
- IMAP worker for seed reply handling
- Warmup detail page per inbox
- ⚠️ **Remaining:** External seed network (platform seeds, third-party like WarmupInbox)

### Phase 6: Campaign Sending ✅ Complete
- Full campaign wizard (setup → sequences → leads → review)
- Template management with spintax editor
- Contact list import (CSV with column mapping)
- BullMQ sending worker with throttling and distribution
- Start/pause/stop/resume campaign controls
- Sequence variants and A/B testing

### Phase 7: Analytics & Tracking ✅ Complete
- Open/click tracking
- Campaign stats (sent, opened, clicked, bounced, replied, unsubscribed)
- Per-campaign analytics page with charts
- Dashboard overview (metrics, activity timeline, infra health)
- Deliverability tracking by provider

### Phase 8: Enterprise & Polish 🔲 Remaining
- ⚠️ **SAML/OIDC SSO** — full enterprise SSO not implemented
- ⚠️ **SSH Console UI** — browser terminal for in-app server access
- ⚠️ **Hybrid Seed Network** — external seed pool integration
- ⚠️ **GDPR compliance features** — data export, right to deletion, consent records
- ⚠️ **SOC 2 hardening** — formal audit trail exports, access review tooling
- Settings & admin UI ✅ (done — account, team, billing, API keys, integrations)
- Performance optimization (ongoing)

---

*Last updated: January 2026*
