# Reputation Feature Spec

**Module Owner:** This session
**Status:** Implemented
**Dependencies:** servers.md (requires IPs, domains, inboxes)
**Sidebar Section:** Infrastructure

---

## Implementation Status

### Implemented
- [x] IP reputation score tracking (0-100)
- [x] Domain health indicators
- [x] Blacklist monitoring (Spamhaus, Barracuda, SORBS, etc.)
- [x] Warmup progress visualization
- [x] Historical reputation graphs
- [x] Reputation alerts on score drops
- [x] Deliverability metrics by email provider (Gmail, Outlook, etc.)
- [x] Reputation overview dashboard
- [x] IP detail view with history
- [x] Domain health detail view
- [x] Automated blacklist checks (scheduled every 6 hours)
- [x] Automated reputation score calculation (scheduled every hour)

### Key Files

**Database:**
- `shared/db/prisma/schema.prisma` - IpReputation, DomainHealth, WarmupStats, ProviderDeliverability, ReputationAlert models

**Backend:**
- `backend/src/repositories/reputation.repository.ts` - Database queries
- `backend/src/services/reputation.service.ts` - Main service
- `backend/src/services/blacklist.service.ts` - DNSBL lookups
- `backend/src/services/reputation-score.service.ts` - Score calculation
- `backend/src/api/controllers/reputation.controller.ts` - Request handlers
- `backend/src/api/routes/reputation.ts` - API routes
- `backend/src/queues/reputation.queue.ts` - Queue with scheduling functions
- `backend/src/queues/reputation.worker.ts` - Worker processor for reputation jobs
- `backend/src/types/queues.ts` - ReputationEvent types

**Shared Types:**
- `shared/types/src/reputation.ts` - Entity types
- `shared/types/src/requests/reputation.ts` - Request schemas

**Frontend:**
- `frontend/hooks/api/useReputation.ts` - React Query hooks
- `frontend/lib/config.ts` - ENDPOINTS.REPUTATION, QUERY_KEYS.reputation*
- `frontend/components/reputation/` - UI components
- `frontend/app/dashboard/reputation/page.tsx` - Main page
- `frontend/app/dashboard/reputation/ips/[ipId]/page.tsx` - IP detail page

---

## Overview

The Reputation module provides visibility into the health and deliverability of your sending infrastructure. It monitors IP addresses for blacklist status, tracks domain authentication health, visualizes warmup progress, and provides historical reputation data to help users maintain high deliverability.

---

## User Flow

### Flow 1: Monitor Reputation
1. User goes to Reputation tab
2. Sees overview of all IPs with health scores
3. Sees domains with authentication status
4. Identifies any issues requiring attention

### Flow 2: Investigate IP Issue
1. User notices IP with low score or blacklist warning
2. Clicks to view IP details
3. Sees which blacklists the IP is on
4. Views historical reputation graph
5. Takes action (pause sending, request delisting)

### Flow 3: Track Warmup Progress
1. User views inbox warming status
2. Sees inbox placement rate (inbox vs spam)
3. Views warmup progress over time
4. Determines when inbox is ready for campaigns

---

## Data Model

### TypeScript Interfaces

```typescript
// IP Reputation Record
interface IpReputation {
  id: string;
  ipAddressId: string;
  score: number;                        // 0-100
  blacklistStatus: BlacklistStatus[];
  metrics: IpMetrics;
  checkedAt: Date;
  createdAt: Date;
}

interface BlacklistStatus {
  provider: string;                     // spamhaus, barracuda, etc.
  listed: boolean;
  listType?: string;                    // SBL, XBL, PBL
  listedSince?: Date;
  delistUrl?: string;
  checkedAt: Date;
}

interface IpMetrics {
  totalSent: number;
  deliveryRate: number;                 // percentage
  bounceRate: number;
  complaintRate: number;
  avgResponseTime: number;              // ms
}

// Domain Health Record
interface DomainHealth {
  id: string;
  domainId: string;
  authStatus: AuthenticationStatus;
  metrics: DomainMetrics;
  checkedAt: Date;
  createdAt: Date;
}

interface AuthenticationStatus {
  spf: {
    valid: boolean;
    record?: string;
    issues?: string[];
  };
  dkim: {
    valid: boolean;
    selector?: string;
    issues?: string[];
  };
  dmarc: {
    valid: boolean;
    policy?: string;
    issues?: string[];
  };
}

interface DomainMetrics {
  totalSent: number;
  deliveryRate: number;
  openRate: number;
  bounceRate: number;
}

// Warmup Statistics
interface WarmupStats {
  id: string;
  inboxId: string;
  date: Date;
  sent: number;
  inbox: number;                        // landed in inbox
  spam: number;                         // landed in spam
  replies: number;
  inboxRate: number;                    // percentage
}

// Deliverability by Provider
interface ProviderDeliverability {
  id: string;
  workspaceId: string;
  provider: string;                     // gmail, outlook, yahoo, etc.
  date: Date;
  sent: number;
  delivered: number;
  bounced: number;
  opened: number;
  deliveryRate: number;
}

// Reputation Alert
interface ReputationAlert {
  id: string;
  workspaceId: string;
  type: 'blacklist_added' | 'score_drop' | 'warmup_issue' | 'auth_failure';
  severity: 'critical' | 'warning' | 'info';
  resourceType: 'ip' | 'domain' | 'inbox';
  resourceId: string;
  message: string;
  details: Record<string, any>;
  acknowledgedAt?: Date;
  createdAt: Date;
}

// Blacklist Provider
interface BlacklistProvider {
  id: string;
  name: string;                         // Spamhaus
  code: string;                         // spamhaus
  checkUrl: string;
  delistUrl?: string;
  importance: 'critical' | 'high' | 'medium' | 'low';
  isActive: boolean;
}
```

### Prisma Schema

```prisma
model IpReputation {
  id            String   @id @default(cuid())
  ipAddressId   String
  score         Int
  blacklistStatus Json   @default("[]")
  metrics       Json     @default("{}")
  checkedAt     DateTime
  createdAt     DateTime @default(now())

  ipAddress IpAddress @relation(fields: [ipAddressId], references: [id], onDelete: Cascade)

  @@index([ipAddressId])
  @@index([checkedAt])
}

model DomainHealth {
  id         String   @id @default(cuid())
  domainId   String
  authStatus Json
  metrics    Json     @default("{}")
  checkedAt  DateTime
  createdAt  DateTime @default(now())

  domain Domain @relation(fields: [domainId], references: [id], onDelete: Cascade)

  @@index([domainId])
  @@index([checkedAt])
}

model WarmupStats {
  id        String   @id @default(cuid())
  inboxId   String
  date      DateTime @db.Date
  sent      Int      @default(0)
  inbox     Int      @default(0)
  spam      Int      @default(0)
  replies   Int      @default(0)
  inboxRate Float    @default(0)
  createdAt DateTime @default(now())

  inboxAccount Inbox @relation(fields: [inboxId], references: [id], onDelete: Cascade)

  @@unique([inboxId, date])
  @@index([inboxId])
  @@index([date])
}

model ProviderDeliverability {
  id           String   @id @default(cuid())
  workspaceId  String
  provider     String
  date         DateTime @db.Date
  sent         Int      @default(0)
  delivered    Int      @default(0)
  bounced      Int      @default(0)
  opened       Int      @default(0)
  deliveryRate Float    @default(0)
  createdAt    DateTime @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, provider, date])
  @@index([workspaceId])
  @@index([date])
}

model ReputationAlert {
  id             String    @id @default(cuid())
  workspaceId    String
  type           String
  severity       String
  resourceType   String
  resourceId     String
  message        String
  details        Json      @default("{}")
  acknowledgedAt DateTime?
  createdAt      DateTime  @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@index([workspaceId])
  @@index([resourceType, resourceId])
  @@index([severity])
  @@index([acknowledgedAt])
}
```

---

## API Endpoints

### IP Reputation

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/reputation/ips` | List all IPs with reputation |
| GET | `/api/v1/reputation/ips/:ipId` | Get IP reputation details |
| GET | `/api/v1/reputation/ips/:ipId/history` | Get IP reputation history |
| POST | `/api/v1/reputation/ips/:ipId/check` | Trigger blacklist check |

### Domain Health

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/reputation/domains` | List all domains with health |
| GET | `/api/v1/reputation/domains/:domainId` | Get domain health details |
| GET | `/api/v1/reputation/domains/:domainId/history` | Get domain health history |
| POST | `/api/v1/reputation/domains/:domainId/check` | Trigger DNS check |

### Warmup Stats

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/reputation/warmup` | Get warmup overview for all inboxes |
| GET | `/api/v1/reputation/warmup/:inboxId` | Get warmup stats for inbox |
| GET | `/api/v1/reputation/warmup/:inboxId/history` | Get warmup history |

### Deliverability

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/reputation/deliverability` | Get deliverability by provider |
| GET | `/api/v1/reputation/deliverability/:provider` | Get provider details |

### Alerts

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/reputation/alerts` | List reputation alerts |
| POST | `/api/v1/reputation/alerts/:id/acknowledge` | Acknowledge alert |
| DELETE | `/api/v1/reputation/alerts/:id` | Dismiss alert |

---

## UI Components

### Reputation Overview Page

```
┌─────────────────────────────────────────────────────────────────┐
│  Reputation                                                      │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌────────────┐ │
│  │     4/5     │ │    3/3      │ │   85.2%     │ │     2      │ │
│  │  IPs Clean  │ │Domains Valid│ │ Inbox Rate  │ │   Alerts   │ │
│  └─────────────┘ └─────────────┘ └─────────────┘ └────────────┘ │
│                                                                  │
│  [IPs]  [Domains]  [Warmup]  [Deliverability]   ← Tabs          │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  IPs TAB                                                         │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ IP Address     │ Server     │ Score  │ Status    │ Action │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ 192.168.1.100  │ mail-01    │ 95/100 │ ● Clean   │ [View] │  │
│  │ 192.168.1.101  │ mail-01    │ 88/100 │ ● Clean   │ [View] │  │
│  │ 192.168.1.102  │ mail-02    │ 72/100 │ ◐ Warning │ [View] │  │
│  │ 192.168.1.103  │ mail-02    │ 45/100 │ ○ Listed  │ [View] │  │
│  │ 192.168.1.104  │ mail-02    │ 91/100 │ ● Clean   │ [View] │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### IP Detail View

```
┌─────────────────────────────────────────────────────────────────┐
│  ← Reputation                                                    │
│                                                                  │
│  192.168.1.103                                                   │
│  mail-02.acme.com                                                │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌────────────┐ │
│  │   45/100    │ │    1,234    │ │   89.2%     │ │    0.8%    │ │
│  │Rep. Score   │ │  Sent Today │ │  Delivered  │ │  Bounced   │ │
│  └─────────────┘ └─────────────┘ └─────────────┘ └────────────┘ │
│                                                                  │
│  ┌─ Blacklist Status ──────────────────────────────────────────┐│
│  │                                           Last check: 2h ago ││
│  │                                                              ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ Provider    │ Status    │ List Type │ Action            │││
│  │  ├─────────────────────────────────────────────────────────┤││
│  │  │ Spamhaus    │ ○ Listed  │ SBL       │ [Request Delist]  │││
│  │  │ Barracuda   │ ● Clean   │ --        │                   │││
│  │  │ SORBS       │ ● Clean   │ --        │                   │││
│  │  │ SpamCop     │ ● Clean   │ --        │                   │││
│  │  │ UCEPROTECT  │ ● Clean   │ --        │                   │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  │  [Check All Blacklists]                                      ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Reputation History (30 days) ──────────────────────────────┐│
│  │                                                              ││
│  │  100 ┤                                                       ││
│  │   80 ┤────────────────────────────╮                         ││
│  │   60 ┤                            ╰───────────              ││
│  │   40 ┤                                       ╰──────        ││
│  │   20 ┤                                                      ││
│  │    0 ┼────────────────────────────────────────────────      ││
│  │      Jan 1        Jan 8         Jan 15        Today         ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Domains Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  DOMAINS TAB                                                     │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Domain       │ SPF    │ DKIM   │ DMARC  │ Score  │ Action │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ acme.com     │ ✓ Pass │ ✓ Pass │ ✓ Pass │ 100%   │ [View] │  │
│  │ acme.io      │ ✓ Pass │ ✗ Fail │ ✓ Pass │ 67%    │ [View] │  │
│  │ newsite.com  │ ✗ Fail │ ✗ Fail │ ✗ Fail │ 0%     │ [View] │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Warmup Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  WARMUP TAB                                                      │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Inbox           │ Day  │ Inbox Rate │ Progress    │ Status │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ john@acme.com   │ 12   │ 85%        │ ████████░░  │ Good   │  │
│  │ sales@acme.com  │ 8    │ 72%        │ ██████░░░░  │ Good   │  │
│  │ support@acme.com│ 3    │ 45%        │ ██░░░░░░░░  │ Early  │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  ┌─ Warmup Trend (7 days) ─────────────────────────────────────┐│
│  │                                                              ││
│  │  100% ┤                              ╭──────────────        ││
│  │   75% ┤              ╭───────────────╯                      ││
│  │   50% ┤      ╭───────╯                                      ││
│  │   25% ┤──────╯                                              ││
│  │    0% ┼────────────────────────────────────────────────     ││
│  │       Day 1    Day 3    Day 5    Day 7    Today             ││
│  │                                                              ││
│  │       ── john@acme.com  ── sales@acme.com                   ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Deliverability Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  DELIVERABILITY TAB                                              │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Provider    │ Sent    │ Delivered │ Bounced │ Open Rate   │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ Gmail       │ 5,234   │ 94.2%     │ 1.2%    │ 24.5%       │  │
│  │ Outlook     │ 3,891   │ 91.8%     │ 2.1%    │ 22.1%       │  │
│  │ Yahoo       │ 1,234   │ 89.5%     │ 3.4%    │ 18.9%       │  │
│  │ Other       │ 2,456   │ 92.1%     │ 1.8%    │ 21.3%       │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  ┌─ Delivery Rate by Provider (30 days) ───────────────────────┐│
│  │                                                              ││
│  │  100% ┤────────────────────────────────────                 ││
│  │   90% ┤  Gmail ─────────────────────────────                ││
│  │   80% ┤  Outlook ───────────────────────                    ││
│  │   70% ┤                                                     ││
│  │       ┼────────────────────────────────────────────────     ││
│  │       Jan 1        Jan 8         Jan 15        Today        ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Alerts Section

```
┌─────────────────────────────────────────────────────────────────┐
│  ┌─ Active Alerts ─────────────────────────────────────────────┐│
│  │                                                              ││
│  │  ⚠ CRITICAL  IP 192.168.1.103 listed on Spamhaus           ││
│  │              2 hours ago                    [View] [Dismiss] ││
│  │                                                              ││
│  │  ⚡ WARNING   Reputation score dropped 20 points            ││
│  │              IP 192.168.1.102 • 1 day ago   [View] [Dismiss] ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### Components List

**Pages:**
- `ReputationPage.tsx` - Main reputation overview with tabs

**Overview:**
- `ReputationMetrics.tsx` - Top-level metric cards
- `ReputationAlerts.tsx` - Active alerts banner

**IP Components:**
- `IpReputationList.tsx` - Table of IPs with scores
- `IpReputationRow.tsx` - Individual IP row
- `IpDetailPage.tsx` - IP detail view
- `BlacklistStatusTable.tsx` - Blacklist check results
- `ReputationHistoryChart.tsx` - Score over time graph
- `ReputationScoreBadge.tsx` - Score with color coding

**Domain Components:**
- `DomainHealthList.tsx` - Table of domains
- `DomainHealthRow.tsx` - Individual domain row
- `AuthStatusBadge.tsx` - SPF/DKIM/DMARC pass/fail

**Warmup Components:**
- `WarmupOverviewList.tsx` - All inboxes warmup status
- `WarmupProgressBar.tsx` - Visual progress indicator
- `WarmupTrendChart.tsx` - Inbox rate over time
- `InboxRateBadge.tsx` - Percentage with status color

**Deliverability Components:**
- `ProviderDeliverabilityList.tsx` - Table by provider
- `ProviderDeliveryChart.tsx` - Trend by provider

---

## Background Jobs

### Blacklist Check Worker

```typescript
// Runs every 6 hours per IP
interface BlacklistCheckJob {
  ipAddressId: string;
}

// Checks against providers:
const BLACKLIST_PROVIDERS = [
  { name: 'Spamhaus', code: 'spamhaus', dnsbl: 'zen.spamhaus.org' },
  { name: 'Barracuda', code: 'barracuda', dnsbl: 'b.barracudacentral.org' },
  { name: 'SORBS', code: 'sorbs', dnsbl: 'dnsbl.sorbs.net' },
  { name: 'SpamCop', code: 'spamcop', dnsbl: 'bl.spamcop.net' },
  { name: 'UCEPROTECT', code: 'uceprotect', dnsbl: 'dnsbl-1.uceprotect.net' },
];
```

### Warmup Sync Worker

```typescript
// Runs every hour per inbox with warmup enabled
interface WarmupSyncJob {
  inboxId: string;
  provider: 'instantly' | 'smartlead';
}

// Fetches stats from provider and stores locally
```

### Reputation Score Calculator

```typescript
// Calculates overall score based on:
// - Blacklist status (critical factor)
// - Delivery rate
// - Bounce rate
// - Complaint rate
// - Warmup inbox rate

function calculateReputationScore(metrics: IpMetrics, blacklistStatus: BlacklistStatus[]): number {
  let score = 100;

  // Blacklist penalties
  for (const bl of blacklistStatus) {
    if (bl.listed) {
      if (bl.provider === 'spamhaus') score -= 40;
      else if (bl.provider === 'barracuda') score -= 25;
      else score -= 15;
    }
  }

  // Delivery rate impact
  if (metrics.deliveryRate < 90) score -= (90 - metrics.deliveryRate);

  // Bounce rate impact
  if (metrics.bounceRate > 5) score -= (metrics.bounceRate - 5) * 2;

  // Complaint rate impact
  if (metrics.complaintRate > 0.1) score -= metrics.complaintRate * 100;

  return Math.max(0, Math.min(100, score));
}
```

---

## Implementation Order

1. **Database Schema**
   - Create Prisma models for IpReputation, DomainHealth, WarmupStats, ProviderDeliverability, ReputationAlert
   - Run migration

2. **Backend API**
   - `routes/reputation.ts`
   - `controllers/reputation.controller.ts`
   - `services/reputation.service.ts`
   - `services/blacklist.service.ts` - DNSBL lookups
   - `services/reputation-score.service.ts` - Score calculation
   - `repositories/reputation.repository.ts`

3. **Background Workers**
   - `workers/blacklist-check.worker.ts`
   - `workers/warmup-sync.worker.ts`
   - `workers/reputation-alert.worker.ts`

4. **Frontend UI**
   - Reputation overview page with tabs
   - IP reputation list and detail view
   - Domain health list
   - Warmup progress visualization
   - Deliverability by provider
   - Alerts management

---

## Testing Checklist

- [ ] IP reputation scores are calculated correctly
- [ ] Blacklist checks work via DNSBL
- [ ] Blacklist status is stored and displayed
- [ ] Domain authentication status is accurate
- [ ] Warmup stats sync from Instantly
- [ ] Warmup stats sync from Smartlead
- [ ] Warmup progress chart renders correctly
- [ ] Deliverability by provider is tracked
- [ ] Alerts are created on blacklist detection
- [ ] Alerts are created on score drops
- [ ] Users can acknowledge/dismiss alerts
- [ ] Reputation history graph shows correct data
- [ ] Manual blacklist check can be triggered
