# Campaigns Feature Spec

**Module Owner:** This session
**Status:** Implemented
**Dependencies:** servers.md (inboxes), lists.md (leads)
**Sidebar Section:** Sales Center

---

## Implementation Status

### Implemented
- [x] Campaign CRUD operations
- [x] Multi-step email sequences
- [x] Spintax support in subject/body
- [x] A/B variant testing (up to 3 per step)
- [x] Scheduling (days, hours, timezone)
- [x] Sending windows configuration
- [x] Inbox assignment to campaigns
- [x] List/lead assignment to campaigns
- [x] Campaign status control (start/pause/stop)
- [x] Per-inbox throttling (emails/hour, daily limits)
- [x] Smart sending distribution across inboxes
- [x] Spintax preview with randomization
- [x] Campaign sending worker
- [x] Campaign list page
- [x] Campaign builder UI
- [x] Campaign detail/analytics page

### Key Files
**Database:**
- `shared/db/prisma/schema.prisma` - Campaign, Sequence, SequenceVariant, CampaignInbox, CampaignLead, Email models

**Backend:**
- `backend/src/repositories/campaign.repository.ts` - CRUD operations
- `backend/src/services/campaign.service.ts` - Business logic
- `backend/src/services/spintax.service.ts` - Spintax parsing/rendering
- `backend/src/api/controllers/campaign.controller.ts` - Request handlers
- `backend/src/api/routes/campaigns.ts` - Route definitions
- `backend/src/queues/campaign.worker.ts` - Campaign sending worker

**Shared Types:**
- `shared/types/src/requests/campaign.ts` - Request/response types and Zod schemas
- `shared/db/src/types.ts` - CampaignStatus, CampaignSchedule, CampaignSettings types

**Frontend:**
- `frontend/hooks/api/useCampaigns.ts` - React Query hooks
- `frontend/lib/config.ts` - API endpoints and query keys
- `frontend/components/campaigns/` - All campaign components
- `frontend/app/dashboard/campaigns/page.tsx` - Campaigns list page
- `frontend/app/dashboard/campaigns/[campaignId]/page.tsx` - Campaign detail page

---

## Overview

The Campaigns module is the core sending functionality of SMTP INFRA. Users create email campaigns with multi-step sequences, write templates with spintax for personalization, assign inboxes and leads, configure scheduling, and launch campaigns. The system handles sending distribution, throttling, and status tracking.

---

## User Flow

### Flow 1: Create Campaign
1. User goes to Campaigns tab
2. Clicks "+ New Campaign"
3. Enters campaign name
4. Creates sequence steps with subject/body
5. Uses spintax for variations `{Hi|Hello} {{first_name}}`
6. Previews rendered email with random spintax
7. Saves as draft

### Flow 2: Configure & Launch
1. User opens draft campaign
2. Assigns inboxes (from addresses)
3. Assigns lead list
4. Configures schedule (days, hours, timezone)
5. Sets throttling limits
6. Reviews summary
7. Clicks "Launch Campaign"

### Flow 3: Monitor & Manage
1. User views active campaigns
2. Sees real-time send progress
3. Can pause/resume campaign
4. Views per-step analytics
5. Stops campaign when complete or manually

---

## Data Model

### TypeScript Interfaces

```typescript
// Campaign
interface Campaign {
  id: string;
  workspaceId: string;
  name: string;
  status: CampaignStatus;
  sequences: Sequence[];
  inboxIds: string[];
  listId: string;
  schedule: CampaignSchedule;
  settings: CampaignSettings;
  stats: CampaignStats;
  startedAt?: Date;
  pausedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

type CampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'active'
  | 'paused'
  | 'completed'
  | 'failed';

// Sequence Step
interface Sequence {
  id: string;
  campaignId: string;
  stepNumber: number;
  delayDays: number;              // days after previous step (0 for first)
  delayHours: number;             // additional hours
  variants: SequenceVariant[];
  stats: SequenceStats;
}

// A/B Variant
interface SequenceVariant {
  id: string;
  sequenceId: string;
  label: 'A' | 'B' | 'C';
  weight: number;                 // percentage (must sum to 100)
  subject: string;                // with spintax
  body: string;                   // with spintax
  stats: VariantStats;
}

interface SequenceStats {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
}

interface VariantStats extends SequenceStats {
  // Same fields, per-variant
}

// Campaign Schedule
interface CampaignSchedule {
  timezone: string;
  sendingDays: number[];          // 0-6 (Sun-Sat)
  sendingWindow: {
    start: string;                // "09:00"
    end: string;                  // "17:00"
  };
  startDate?: Date;               // scheduled start
}

// Campaign Settings
interface CampaignSettings {
  throttlePerInbox: number;       // emails per hour per inbox
  dailyLimitPerInbox: number;     // max per day per inbox
  totalDailyLimit?: number;       // overall campaign daily limit
  trackOpens: boolean;
  trackClicks: boolean;
  stopOnReply: boolean;           // stop sequence when lead replies
  stopOnClick: boolean;           // stop sequence when lead clicks
  useSmartDistribution: boolean;  // distribute across inboxes intelligently
}

// Campaign Stats
interface CampaignStats {
  totalLeads: number;
  queued: number;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
  unsubscribed: number;
  openRate: number;
  clickRate: number;
  replyRate: number;
  bounceRate: number;
}

// Campaign Lead (junction table)
interface CampaignLead {
  id: string;
  campaignId: string;
  leadId: string;
  status: CampaignLeadStatus;
  currentStep: number;
  nextSendAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

type CampaignLeadStatus =
  | 'queued'
  | 'in_progress'
  | 'completed'
  | 'replied'
  | 'bounced'
  | 'unsubscribed'
  | 'paused';

// Email (sent message)
interface Email {
  id: string;
  workspaceId: string;
  campaignId: string;
  sequenceId: string;
  variantId: string;
  leadId: string;
  inboxId: string;
  toAddress: string;
  subject: string;                // rendered
  body: string;                   // rendered
  status: EmailStatus;
  messageId?: string;             // SMTP message ID
  sentAt?: Date;
  deliveredAt?: Date;
  openedAt?: Date;
  clickedAt?: Date;
  repliedAt?: Date;
  bouncedAt?: Date;
  bounceType?: 'hard' | 'soft';
  createdAt: Date;
}

type EmailStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'opened'
  | 'clicked'
  | 'replied'
  | 'bounced'
  | 'failed';

// Spintax Types
interface SpintaxBlock {
  original: string;
  options: string[];
  selected?: string;
}

interface MergeField {
  field: string;                  // {{first_name}}
  value?: string;
}
```

### Prisma Schema

```prisma
model Campaign {
  id          String    @id @default(cuid())
  workspaceId String
  name        String
  status      String    @default("draft")
  schedule    Json      @default("{}")
  settings    Json      @default("{}")
  stats       Json      @default("{}")
  listId      String?
  startedAt   DateTime?
  pausedAt    DateTime?
  completedAt DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  workspace      Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  list           List?           @relation(fields: [listId], references: [id], onDelete: SetNull)
  sequences      Sequence[]
  campaignInboxes CampaignInbox[]
  campaignLeads  CampaignLead[]
  emails         Email[]

  @@index([workspaceId])
  @@index([status])
  @@index([listId])
}

model Sequence {
  id         String   @id @default(cuid())
  campaignId String
  stepNumber Int
  delayDays  Int      @default(0)
  delayHours Int      @default(0)
  stats      Json     @default("{}")
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  campaign Campaign          @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  variants SequenceVariant[]
  emails   Email[]

  @@unique([campaignId, stepNumber])
  @@index([campaignId])
}

model SequenceVariant {
  id         String   @id @default(cuid())
  sequenceId String
  label      String
  weight     Int      @default(100)
  subject    String
  body       String   @db.Text
  stats      Json     @default("{}")
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  sequence Sequence @relation(fields: [sequenceId], references: [id], onDelete: Cascade)
  emails   Email[]

  @@index([sequenceId])
}

model CampaignInbox {
  id         String   @id @default(cuid())
  campaignId String
  inboxId    String
  isActive   Boolean  @default(true)
  createdAt  DateTime @default(now())

  campaign Campaign @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  inbox    Inbox    @relation(fields: [inboxId], references: [id], onDelete: Cascade)

  @@unique([campaignId, inboxId])
  @@index([campaignId])
  @@index([inboxId])
}

model CampaignLead {
  id          String    @id @default(cuid())
  campaignId  String
  leadId      String
  status      String    @default("queued")
  currentStep Int       @default(0)
  nextSendAt  DateTime?
  completedAt DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  campaign Campaign @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  lead     Lead     @relation(fields: [leadId], references: [id], onDelete: Cascade)

  @@unique([campaignId, leadId])
  @@index([campaignId])
  @@index([leadId])
  @@index([status])
  @@index([nextSendAt])
}

model Email {
  id         String    @id @default(cuid())
  workspaceId String
  campaignId String
  sequenceId String
  variantId  String
  leadId     String
  inboxId    String
  toAddress  String
  subject    String
  body       String    @db.Text
  status     String    @default("queued")
  messageId  String?
  sentAt     DateTime?
  deliveredAt DateTime?
  openedAt   DateTime?
  clickedAt  DateTime?
  repliedAt  DateTime?
  bouncedAt  DateTime?
  bounceType String?
  createdAt  DateTime  @default(now())

  workspace Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  campaign  Campaign        @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  sequence  Sequence        @relation(fields: [sequenceId], references: [id], onDelete: Cascade)
  variant   SequenceVariant @relation(fields: [variantId], references: [id], onDelete: Cascade)
  lead      Lead            @relation(fields: [leadId], references: [id], onDelete: Cascade)
  inbox     Inbox           @relation(fields: [inboxId], references: [id], onDelete: Cascade)

  @@index([workspaceId])
  @@index([campaignId])
  @@index([sequenceId])
  @@index([leadId])
  @@index([inboxId])
  @@index([status])
  @@index([sentAt])
}
```

---

## API Endpoints

### Smartlead Reference

| Smartlead Endpoint | SMTP INFRA Equivalent |
|--------------------|----------------------|
| `POST /api/v1/campaigns/create` | `POST /api/v1/campaigns` |
| `GET /api/v1/campaigns/{id}` | `GET /api/v1/campaigns/:id` |
| `GET /api/v1/campaigns` | `GET /api/v1/campaigns` |
| `POST /api/v1/campaigns/{id}/sequences` | `POST /api/v1/campaigns/:id/sequences` |
| `GET /api/v1/campaigns/{id}/sequences` | `GET /api/v1/campaigns/:id/sequences` |
| `POST /api/v1/campaigns/{id}/schedule` | `PATCH /api/v1/campaigns/:id/schedule` |
| `POST /api/v1/campaigns/{id}/settings` | `PATCH /api/v1/campaigns/:id/settings` |
| `POST /api/v1/campaigns/{id}/status` | `POST /api/v1/campaigns/:id/status` |
| `GET /api/v1/campaigns/{id}/statistics` | `GET /api/v1/campaigns/:id/stats` |

### Campaigns

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/campaigns` | List all campaigns |
| POST | `/api/v1/campaigns` | Create new campaign |
| GET | `/api/v1/campaigns/:id` | Get campaign details |
| PATCH | `/api/v1/campaigns/:id` | Update campaign |
| DELETE | `/api/v1/campaigns/:id` | Delete campaign |
| POST | `/api/v1/campaigns/:id/duplicate` | Duplicate campaign |

### Campaign Status

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/campaigns/:id/start` | Start campaign |
| POST | `/api/v1/campaigns/:id/pause` | Pause campaign |
| POST | `/api/v1/campaigns/:id/resume` | Resume campaign |
| POST | `/api/v1/campaigns/:id/stop` | Stop campaign |

### Sequences

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/campaigns/:id/sequences` | Get all sequences |
| POST | `/api/v1/campaigns/:id/sequences` | Create/update sequences |
| DELETE | `/api/v1/campaigns/:id/sequences/:seqId` | Delete sequence |

### Variants

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/sequences/:id/variants` | Add variant |
| PATCH | `/api/v1/variants/:id` | Update variant |
| DELETE | `/api/v1/variants/:id` | Delete variant |

### Campaign Configuration

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/campaigns/:id/inboxes` | Get assigned inboxes |
| POST | `/api/v1/campaigns/:id/inboxes` | Assign inboxes |
| DELETE | `/api/v1/campaigns/:id/inboxes/:inboxId` | Remove inbox |
| PATCH | `/api/v1/campaigns/:id/schedule` | Update schedule |
| PATCH | `/api/v1/campaigns/:id/settings` | Update settings |
| POST | `/api/v1/campaigns/:id/list` | Assign lead list |

### Campaign Leads

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/campaigns/:id/leads` | Get campaign leads with status |
| POST | `/api/v1/campaigns/:id/leads/:leadId/pause` | Pause lead in campaign |
| POST | `/api/v1/campaigns/:id/leads/:leadId/resume` | Resume lead |

### Analytics

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/campaigns/:id/stats` | Get campaign statistics |
| GET | `/api/v1/campaigns/:id/stats/sequences` | Stats by sequence |
| GET | `/api/v1/campaigns/:id/stats/variants` | Stats by variant |
| GET | `/api/v1/campaigns/:id/stats/timeline` | Stats over time |

### Spintax

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/spintax/preview` | Preview rendered spintax |
| POST | `/api/v1/spintax/validate` | Validate spintax syntax |

---

## UI Components

### Campaigns List Page

```
┌─────────────────────────────────────────────────────────────────┐
│  Campaigns                                     [+ New Campaign]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─ Filters ───────────────────────────────────────────────────┐│
│  │  Status: [All ▼]        Search: [🔍 Search campaigns...]    ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Name              │ Status  │ Sent/Total │ Opens │ Action │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ January Outreach  │ ● Active│ 2,341/5000 │ 23.4% │  [→]   │  │
│  │ Q1 Prospects      │ ◐ Paused│ 890/12000  │ 18.2% │  [→]   │  │
│  │ Product Launch    │ ✓ Done  │ 5000/5000  │ 31.2% │  [→]   │  │
│  │ Re-engagement     │ ○ Draft │ 0/3500     │ --    │  [→]   │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Campaign Builder - Sequences

```
┌─────────────────────────────────────────────────────────────────┐
│  ← Campaigns                                                     │
│                                                                  │
│  January Outreach                                    ○ Draft     │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  [Sequences]  [Inboxes]  [Leads]  [Schedule]  [Settings]        │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  SEQUENCES TAB                                   [+ Add Step]    │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  ┌─ Step 1: Initial Email ─────────────────────────────────────┐│
│  │  Delay: Immediately                              [A] [+B +C] ││
│  │                                                              ││
│  │  Subject:                                                    ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ {Quick question|Reaching out} about {{company}}         │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  │  Body:                                                       ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ {Hi|Hello|Hey} {{first_name}},                          │││
│  │  │                                                          │││
│  │  │ {I noticed|I saw|I came across} {{company}} and         │││
│  │  │ {wanted to reach out|thought I'd connect} about...      │││
│  │  │                                                          │││
│  │  │ {Best|Thanks|Cheers},                                    │││
│  │  │ {{sender_name}}                                          │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  │  [Preview]                                      [Delete Step]││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Step 2: Follow Up ─────────────────────────────────────────┐│
│  │  Delay: 3 days after Step 1                      [A]        ││
│  │                                                              ││
│  │  Subject:                                                    ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ Re: {Quick question|Reaching out} about {{company}}     │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  │  Body:                                                       ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ {Hi|Hey} {{first_name}},                                │││
│  │  │                                                          │││
│  │  │ {Just following up|Wanted to check in} on my last       │││
│  │  │ email...                                                 │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  │  [Preview]                                      [Delete Step]││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  [+ Add Step]                                                    │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                              [Save Draft]  [Continue to Inboxes] │
└─────────────────────────────────────────────────────────────────┘
```

### Spintax Preview Modal

```
┌─────────────────────────────────────────────────────────────────┐
│  Email Preview                                            [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Preview with sample data:                                       │
│                                                                  │
│  To: john@example.com                                            │
│  From: sales@acme.com                                            │
│                                                                  │
│  Subject: Quick question about Acme Corp                         │
│                                                                  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                                                              ││
│  │ Hi John,                                                    ││
│  │                                                              ││
│  │ I noticed Acme Corp and wanted to reach out about...        ││
│  │                                                              ││
│  │ Best,                                                        ││
│  │ Sarah                                                        ││
│  │                                                              ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  [🔄 Randomize Again]                                           │
│                                                                  │
│  ─────────────────────────────────────────────────────────────  │
│                                                                  │
│  Spintax variations detected: 8                                  │
│  Merge fields: {{first_name}}, {{company}}, {{sender_name}}     │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                                        [Close]   │
└─────────────────────────────────────────────────────────────────┘
```

### Campaign Builder - Inboxes Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  INBOXES TAB                                                     │
│                                                                  │
│  Select inboxes to send from:                                    │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ [✓]│ Inbox           │ Domain   │ Status   │ Warmup      │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ [✓]│ john@acme.com   │ acme.com │ ● Active │ 85% Ready   │  │
│  │ [✓]│ sales@acme.com  │ acme.com │ ● Active │ 92% Ready   │  │
│  │ [ ]│ support@acme.com│ acme.com │ ◐ Warming│ 45% ...     │  │
│  │ [✓]│ info@acme.io    │ acme.io  │ ● Active │ 78% Ready   │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  Selected: 3 inboxes                                             │
│                                                                  │
│  ⚠ Inboxes still warming are not recommended for campaigns     │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                [Back]  [Continue to Lead List]   │
└─────────────────────────────────────────────────────────────────┘
```

### Campaign Builder - Schedule Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  SCHEDULE TAB                                                    │
│                                                                  │
│  ┌─ Timezone ──────────────────────────────────────────────────┐│
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ America/New_York (EST)                              ▼   │││
│  │  └─────────────────────────────────────────────────────────┘││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Sending Window ────────────────────────────────────────────┐│
│  │                                                              ││
│  │  Start Time          End Time                                ││
│  │  ┌───────────┐       ┌───────────┐                          ││
│  │  │ 09:00     │       │ 17:00     │                          ││
│  │  └───────────┘       └───────────┘                          ││
│  │                                                              ││
│  │  Emails will only be sent between these hours.              ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Sending Days ──────────────────────────────────────────────┐│
│  │                                                              ││
│  │  [✓] Mon  [✓] Tue  [✓] Wed  [✓] Thu  [✓] Fri  [ ] Sat  [ ] Sun││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Start Date (Optional) ─────────────────────────────────────┐│
│  │                                                              ││
│  │  ○ Start immediately when launched                           ││
│  │  ● Schedule start: [January 20, 2026] [09:00 AM]            ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                   [Back]  [Continue to Settings] │
└─────────────────────────────────────────────────────────────────┘
```

### Campaign Builder - Settings Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  SETTINGS TAB                                                    │
│                                                                  │
│  ┌─ Throttling ────────────────────────────────────────────────┐│
│  │                                                              ││
│  │  Emails per hour (per inbox)      Daily limit (per inbox)   ││
│  │  ┌───────────────────────┐        ┌───────────────────────┐ ││
│  │  │ 30                    │        │ 50                    │ ││
│  │  └───────────────────────┘        └───────────────────────┘ ││
│  │                                                              ││
│  │  Total daily limit (all inboxes)                            ││
│  │  ┌───────────────────────┐                                  ││
│  │  │ 500                   │  (optional)                      ││
│  │  └───────────────────────┘                                  ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Tracking ──────────────────────────────────────────────────┐│
│  │                                                              ││
│  │  [✓] Track email opens (adds tracking pixel)                ││
│  │  [✓] Track link clicks (wraps links)                        ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Behavior ──────────────────────────────────────────────────┐│
│  │                                                              ││
│  │  [✓] Stop sending to lead when they reply                   ││
│  │  [ ] Stop sending to lead when they click a link            ││
│  │  [✓] Use smart distribution (balance across inboxes)        ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                       [Back]  [Review & Launch]  │
└─────────────────────────────────────────────────────────────────┘
```

### Campaign Active View

```
┌─────────────────────────────────────────────────────────────────┐
│  ← Campaigns                                                     │
│                                                                  │
│  January Outreach                                   ● Active     │
│  Started Jan 15, 2026                        [Pause] [Stop]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌────────────┐ │
│  │   2,341     │ │   23.4%     │ │    5.2%     │ │    2.1%    │ │
│  │    Sent     │ │   Opened    │ │   Clicked   │ │  Replied   │ │
│  └─────────────┘ └─────────────┘ └─────────────┘ └────────────┘ │
│                                                                  │
│  ┌─ Progress ──────────────────────────────────────────────────┐│
│  │                                                              ││
│  │  ████████████████████░░░░░░░░░░░░░░░░░░░░░░░░  46.8%        ││
│  │  2,341 / 5,000 leads processed                               ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Sequence Performance ──────────────────────────────────────┐│
│  │                                                              ││
│  │  Step 1: Initial Email                                       ││
│  │  Sent: 2,341  │  Opens: 548 (23.4%)  │  Replies: 49 (2.1%)  ││
│  │                                                              ││
│  │  Step 2: Follow Up                                           ││
│  │  Sent: 891   │  Opens: 156 (17.5%)  │  Replies: 23 (2.6%)   ││
│  │                                                              ││
│  │  Step 3: Final                                               ││
│  │  Sent: 234   │  Opens: 45 (19.2%)   │  Replies: 8 (3.4%)    ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Activity Timeline ─────────────────────────────────────────┐│
│  │                                                              ││
│  │  100 ┤▃▅█▆▄▂▃▅▆█▇▅▃▂▄▆█▇▅▃▄▅▆▇█▆▄▃▂                        ││
│  │      ┼────────────────────────────────────────────────       ││
│  │      Jan 15              Jan 16              Jan 17          ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Components List

**Pages:**
- `CampaignsPage.tsx` - Campaigns list
- `CampaignBuilderPage.tsx` - Create/edit campaign
- `CampaignDetailPage.tsx` - Active campaign view

**Campaign List:**
- `CampaignsList.tsx` - Table of campaigns
- `CampaignRow.tsx` - Individual campaign row
- `CampaignStatusBadge.tsx` - Status indicator
- `CampaignProgressBar.tsx` - Send progress

**Sequence Builder:**
- `SequenceBuilder.tsx` - Main sequence editor
- `SequenceStep.tsx` - Individual step component
- `SequenceVariant.tsx` - A/B variant editor
- `AddStepButton.tsx` - Add new step
- `DelaySelector.tsx` - Delay configuration

**Email Editor:**
- `EmailSubjectInput.tsx` - Subject with spintax
- `EmailBodyEditor.tsx` - Body with spintax
- `SpintaxHighlighter.tsx` - Syntax highlighting
- `MergeFieldPicker.tsx` - Insert merge fields
- `SpintaxPreviewModal.tsx` - Preview rendered email

**Configuration:**
- `InboxSelector.tsx` - Multi-select inboxes
- `ListSelector.tsx` - Select lead list
- `ScheduleConfig.tsx` - Schedule settings
- `ThrottlingConfig.tsx` - Throttle settings
- `TrackingConfig.tsx` - Open/click tracking
- `BehaviorConfig.tsx` - Stop conditions

**Analytics:**
- `CampaignStats.tsx` - Overall statistics
- `SequenceStats.tsx` - Per-step stats
- `VariantComparison.tsx` - A/B test results
- `CampaignTimeline.tsx` - Activity chart

---

## Spintax Processing

```typescript
// Parse spintax: {option1|option2|option3}
function parseSpintax(text: string): SpintaxBlock[] {
  const regex = /\{([^{}]+)\}/g;
  const blocks: SpintaxBlock[] = [];
  let match;

  while ((match = regex.exec(text)) !== null) {
    blocks.push({
      original: match[0],
      options: match[1].split('|').map(s => s.trim())
    });
  }

  return blocks;
}

// Render spintax with random selection
function renderSpintax(text: string): string {
  return text.replace(/\{([^{}]+)\}/g, (match, options) => {
    const choices = options.split('|').map(s => s.trim());
    return choices[Math.floor(Math.random() * choices.length)];
  });
}

// Parse merge fields: {{field_name}}
function parseMergeFields(text: string): MergeField[] {
  const regex = /\{\{(\w+)\}\}/g;
  const fields: MergeField[] = [];
  let match;

  while ((match = regex.exec(text)) !== null) {
    fields.push({ field: match[1] });
  }

  return fields;
}

// Render merge fields with lead data
function renderMergeFields(text: string, lead: Lead, inbox: Inbox): string {
  const data = {
    first_name: lead.firstName || '',
    last_name: lead.lastName || '',
    company: lead.company || '',
    email: lead.email,
    sender_name: inbox.displayName,
    sender_email: inbox.email,
    ...lead.customFields
  };

  return text.replace(/\{\{(\w+)\}\}/g, (match, field) => {
    return data[field] || '';
  });
}
```

---

## Sending Worker

```typescript
// Campaign sending job
interface SendingJob {
  campaignId: string;
  batchSize: number;
}

// Worker process
async function processCampaignSending(job: SendingJob) {
  const campaign = await getCampaign(job.campaignId);

  // Get leads ready to send
  const leads = await getLeadsToSend(campaign.id, job.batchSize);

  for (const campaignLead of leads) {
    // Check throttle limits
    const inbox = await selectInbox(campaign);
    if (!canSendFromInbox(inbox)) continue;

    // Get current sequence step
    const sequence = campaign.sequences[campaignLead.currentStep];

    // Select variant based on weights
    const variant = selectVariant(sequence.variants);

    // Render email
    const lead = await getLead(campaignLead.leadId);
    const subject = renderEmail(variant.subject, lead, inbox);
    const body = renderEmail(variant.body, lead, inbox);

    // Send email
    const result = await sendEmail({
      from: inbox,
      to: lead.email,
      subject,
      body,
      trackOpens: campaign.settings.trackOpens,
      trackClicks: campaign.settings.trackClicks
    });

    // Record result
    await recordEmailSent(campaign, sequence, variant, lead, inbox, result);

    // Schedule next step or mark complete
    if (campaignLead.currentStep < campaign.sequences.length - 1) {
      await scheduleNextStep(campaignLead, sequence);
    } else {
      await markLeadComplete(campaignLead);
    }
  }
}
```

---

## Implementation Order

1. **Database Schema**
   - Create Prisma models for Campaign, Sequence, SequenceVariant, CampaignInbox, CampaignLead, Email
   - Run migration

2. **Backend API - Campaigns**
   - `routes/campaigns.ts`
   - `controllers/campaigns.controller.ts`
   - `services/campaign.service.ts`
   - `repositories/campaign.repository.ts`

3. **Spintax Processing**
   - `services/spintax.service.ts`
   - Parsing, rendering, validation

4. **Sequence Management**
   - `services/sequence.service.ts`
   - CRUD for sequences and variants

5. **Sending Worker**
   - `workers/campaign-sending.worker.ts`
   - Throttling, distribution, scheduling
   - `services/email-sender.service.ts`
   - Open/click tracking integration

6. **Frontend UI**
   - Campaigns list page
   - Campaign builder with tabs
   - Sequence editor with spintax
   - Spintax preview
   - Campaign active view with analytics

---

## Testing Checklist

- [ ] User can create a new campaign
- [ ] User can add sequence steps
- [ ] Spintax is parsed and highlighted correctly
- [ ] Spintax preview shows random variations
- [ ] Merge fields are replaced with lead data
- [ ] User can add A/B variants
- [ ] User can assign inboxes
- [ ] User can assign lead list
- [ ] Schedule configuration saves correctly
- [ ] Throttling is enforced per inbox
- [ ] Campaign can be started
- [ ] Campaign can be paused/resumed
- [ ] Campaign can be stopped
- [ ] Emails are sent correctly
- [ ] Open tracking works
- [ ] Click tracking works
- [ ] Reply detection stops sequence
- [ ] Campaign stats update in real-time
- [ ] Sequence stats show per-step performance
