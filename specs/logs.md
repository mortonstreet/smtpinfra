# Logs Feature Spec

**Module Owner:** This session
**Status:** Implemented
**Dependencies:** servers.md, campaigns.md (requires servers and email sending)
**Sidebar Section:** Infrastructure

---

## Implementation Status

### Implemented
- [x] Server connection logs
- [x] SMTP sending logs (success/failure)
- [x] Bounce logs with categorization (hard/soft)
- [x] Error tracking and categorization
- [x] Log filtering by type, date, status
- [x] Log search functionality
- [x] Log export (CSV)
- [x] Log retention settings (cleanup endpoint)
- [x] Logs overview page
- [x] Log detail view

### Not Implemented
- [ ] Real-time log streaming (WebSocket - marked as optional in spec)

### Key Files

**Backend:**
- `shared/db/prisma/schema.prisma` - Log, EmailSendLog, ServerConnectionLog, BounceLog models
- `shared/db/src/types.ts` - DB types for log models
- `shared/types/src/requests/logs.ts` - API request/response types
- `backend/src/repositories/log.repository.ts` - Database access layer
- `backend/src/services/log.service.ts` - Business logic
- `backend/src/api/controllers/log.controller.ts` - Request handlers
- `backend/src/api/routes/logs.ts` - API routes

**Frontend:**
- `frontend/hooks/api/useLogs.ts` - React Query hooks
- `frontend/components/logs/LogLevelBadge.tsx` - Level indicator badge
- `frontend/components/logs/LogTypeBadge.tsx` - Type indicator badge
- `frontend/components/logs/SendStatusBadge.tsx` - Send status badge
- `frontend/components/logs/BounceTypeBadge.tsx` - Bounce type badge
- `frontend/components/logs/LogFilters.tsx` - Filter component
- `frontend/components/logs/LogsList.tsx` - General logs list
- `frontend/components/logs/EmailSendLogsList.tsx` - Email logs list
- `frontend/components/logs/ServerLogsList.tsx` - Server logs list
- `frontend/components/logs/BounceLogsList.tsx` - Bounce logs list
- `frontend/components/logs/LogDetailModal.tsx` - Detail modal
- `frontend/app/dashboard/logs/page.tsx` - Main logs page

---

## Overview

The Logs module provides visibility into all system activities related to email infrastructure and sending. It captures server connection events, SMTP sending attempts (success and failure), bounce notifications, and system errors. Users can filter, search, and export logs for debugging and compliance purposes.

---

## User Flow

### Flow 1: Debug Delivery Issue
1. User notices emails not being delivered
2. Goes to Logs tab
3. Filters by inbox and "failed" status
4. Views error details for specific send attempts
5. Identifies root cause (authentication error, blacklisted, etc.)

### Flow 2: Monitor Sending Activity
1. User goes to Logs tab
2. Views real-time sending log stream
3. Sees success/failure for each email sent
4. Monitors bounce rate in real-time

### Flow 3: Export for Compliance
1. User needs sending records for audit
2. Goes to Logs tab
3. Sets date range filter
4. Exports logs to CSV

---

## Data Model

### TypeScript Interfaces

```typescript
// Log Entry (generic)
interface LogEntry {
  id: string;
  workspaceId: string;
  type: LogType;
  level: 'info' | 'warning' | 'error';
  message: string;
  metadata: Record<string, any>;
  resourceType?: string;
  resourceId?: string;
  createdAt: Date;
}

type LogType =
  | 'server_connect'
  | 'server_disconnect'
  | 'server_error'
  | 'email_sent'
  | 'email_failed'
  | 'email_bounced'
  | 'email_delivered'
  | 'warmup_sent'
  | 'warmup_received'
  | 'dns_verified'
  | 'dns_failed'
  | 'inbox_created'
  | 'campaign_started'
  | 'campaign_paused'
  | 'campaign_completed';

// Email Send Log (specific)
interface EmailSendLog {
  id: string;
  workspaceId: string;
  emailId: string;
  campaignId?: string;
  inboxId: string;
  toAddress: string;
  subject: string;
  status: 'sent' | 'failed' | 'bounced' | 'delivered';
  smtpResponse?: string;
  errorCode?: string;
  errorMessage?: string;
  sentAt?: Date;
  deliveredAt?: Date;
  bouncedAt?: Date;
  bounceType?: 'hard' | 'soft';
  bounceReason?: string;
  createdAt: Date;
}

// Server Connection Log
interface ServerConnectionLog {
  id: string;
  workspaceId: string;
  serverId: string;
  event: 'connect' | 'disconnect' | 'error' | 'reconnect';
  success: boolean;
  errorMessage?: string;
  responseTime?: number;
  createdAt: Date;
}

// Bounce Log
interface BounceLog {
  id: string;
  workspaceId: string;
  emailId: string;
  inboxId: string;
  toAddress: string;
  bounceType: 'hard' | 'soft';
  bounceCode: string;
  bounceMessage: string;
  originalMessageId?: string;
  createdAt: Date;
}

// Log Filter Options
interface LogFilter {
  types?: LogType[];
  levels?: ('info' | 'warning' | 'error')[];
  serverId?: string;
  inboxId?: string;
  campaignId?: string;
  status?: string;
  search?: string;
  startDate?: Date;
  endDate?: Date;
}
```

### Prisma Schema

```prisma
model Log {
  id           String   @id @default(cuid())
  workspaceId  String
  type         String
  level        String   @default("info")
  message      String
  metadata     Json     @default("{}")
  resourceType String?
  resourceId   String?
  createdAt    DateTime @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@index([workspaceId])
  @@index([type])
  @@index([level])
  @@index([resourceType, resourceId])
  @@index([createdAt])
}

model EmailSendLog {
  id           String    @id @default(cuid())
  workspaceId  String
  emailId      String?
  campaignId   String?
  inboxId      String
  toAddress    String
  subject      String
  status       String
  smtpResponse String?
  errorCode    String?
  errorMessage String?
  sentAt       DateTime?
  deliveredAt  DateTime?
  bouncedAt    DateTime?
  bounceType   String?
  bounceReason String?
  createdAt    DateTime  @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  inbox     Inbox     @relation(fields: [inboxId], references: [id], onDelete: Cascade)
  campaign  Campaign? @relation(fields: [campaignId], references: [id], onDelete: SetNull)

  @@index([workspaceId])
  @@index([inboxId])
  @@index([campaignId])
  @@index([status])
  @@index([createdAt])
  @@index([toAddress])
}

model ServerConnectionLog {
  id           String   @id @default(cuid())
  workspaceId  String
  serverId     String
  event        String
  success      Boolean
  errorMessage String?
  responseTime Int?
  createdAt    DateTime @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  server    Server    @relation(fields: [serverId], references: [id], onDelete: Cascade)

  @@index([workspaceId])
  @@index([serverId])
  @@index([event])
  @@index([createdAt])
}

model BounceLog {
  id               String   @id @default(cuid())
  workspaceId      String
  emailId          String?
  inboxId          String
  toAddress        String
  bounceType       String
  bounceCode       String
  bounceMessage    String
  originalMessageId String?
  createdAt        DateTime @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  inbox     Inbox     @relation(fields: [inboxId], references: [id], onDelete: Cascade)

  @@index([workspaceId])
  @@index([inboxId])
  @@index([bounceType])
  @@index([createdAt])
}
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/logs` | List logs with filtering |
| GET | `/api/v1/logs/:id` | Get log entry details |
| GET | `/api/v1/logs/email` | List email send logs |
| GET | `/api/v1/logs/server` | List server connection logs |
| GET | `/api/v1/logs/bounces` | List bounce logs |
| GET | `/api/v1/logs/export` | Export logs to CSV |
| GET | `/api/v1/logs/stream` | WebSocket endpoint for real-time logs |
| DELETE | `/api/v1/logs/cleanup` | Delete logs older than retention period |

### Query Parameters

```typescript
// GET /api/v1/logs
{
  type?: string;           // Filter by log type
  level?: string;          // info, warning, error
  serverId?: string;       // Filter by server
  inboxId?: string;        // Filter by inbox
  campaignId?: string;     // Filter by campaign
  status?: string;         // sent, failed, bounced
  search?: string;         // Search in message/address
  startDate?: string;      // ISO date string
  endDate?: string;        // ISO date string
  limit?: number;          // Default 50, max 100
  offset?: number;         // Pagination offset
}
```

---

## UI Components

### Logs Overview Page

```
┌─────────────────────────────────────────────────────────────────┐
│  Logs                                               [Export CSV] │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─ Filters ───────────────────────────────────────────────────┐│
│  │                                                              ││
│  │  Type           Level         Server         Date Range      ││
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌─────────────┐  ││
│  │  │ All    ▼ │  │ All    ▼ │  │ All    ▼ │  │ Last 7 days▼│  ││
│  │  └──────────┘  └──────────┘  └──────────┘  └─────────────┘  ││
│  │                                                              ││
│  │  Search                                                      ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ 🔍 Search logs...                                        │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  [All Logs]  [Sending]  [Bounces]  [Server]        ← Tabs       │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Time       │ Type      │ Level │ Message            │ Dtls│  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ 2:34:12 PM │ email_sent│ info  │ Sent to john@...   │ [→] │  │
│  │ 2:34:10 PM │ email_sent│ info  │ Sent to jane@...   │ [→] │  │
│  │ 2:34:08 PM │ email_fail│ error │ Failed: auth error │ [→] │  │
│  │ 2:33:55 PM │ email_sent│ info  │ Sent to bob@...    │ [→] │  │
│  │ 2:33:42 PM │ bounce    │ warn  │ Hard bounce: ...   │ [→] │  │
│  │ 2:33:30 PM │ email_sent│ info  │ Sent to alice@...  │ [→] │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│                    [← Prev]  Page 1 of 24  [Next →]             │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Sending Logs Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  SENDING TAB                                                     │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Time       │ From           │ To             │ Status│ Act│  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ 2:34:12 PM │ john@acme.com  │ lead@corp.com  │ ✓ Sent│ [→]│  │
│  │ 2:34:10 PM │ john@acme.com  │ user@biz.com   │ ✓ Sent│ [→]│  │
│  │ 2:34:08 PM │ sales@acme.com │ test@mail.com  │ ✗ Fail│ [→]│  │
│  │ 2:33:55 PM │ john@acme.com  │ info@xyz.com   │ ✓ Sent│ [→]│  │
│  │ 2:33:42 PM │ sales@acme.com │ bad@invalid    │ ◐ Bnce│ [→]│  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Log Detail Modal

```
┌─────────────────────────────────────────────────────────────────┐
│  Log Details                                              [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Type: email_sent                        Level: info             │
│  Time: January 15, 2026 2:34:12 PM                               │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  Message                                                         │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Email sent successfully to john@example.com                  ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Details                                                         │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  From Inbox:     sales@acme.com                                  │
│  To Address:     john@example.com                                │
│  Subject:        Quick question about your project               │
│  Campaign:       January Outreach                                │
│  Server:         mail-01.acme.com                                │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  SMTP Response                                                   │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ 250 2.0.0 OK 1705341252 abc123 - gsmtp                      ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                                        [Close]   │
└─────────────────────────────────────────────────────────────────┘
```

### Error Log Detail

```
┌─────────────────────────────────────────────────────────────────┐
│  Log Details                                              [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Type: email_failed                      Level: error            │
│  Time: January 15, 2026 2:34:08 PM                               │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  ┌─ Error Message ─────────────────────────────────────────────┐│
│  │                                                              ││
│  │  SMTP authentication failed: Invalid credentials            ││
│  │                                                              ││
│  │  Error Code: 535                                             ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Details                                                         │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  From Inbox:     sales@acme.com                                  │
│  To Address:     test@example.com                                │
│  Server:         mail-01.acme.com                                │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  SMTP Response                                                   │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ 535 5.7.8 Error: authentication failed                      ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Suggested Actions                                               │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  • Check inbox SMTP credentials in Settings                     │
│  • Verify server allows less secure app access                  │
│  • Test connection from Servers page                            │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                            [Go to Inbox Settings]      [Close]   │
└─────────────────────────────────────────────────────────────────┘
```

### Components List

**Pages:**
- `LogsPage.tsx` - Main logs page with tabs and filters

**Filters:**
- `LogFilters.tsx` - Filter bar component
- `LogTypeFilter.tsx` - Dropdown for log type
- `LogLevelFilter.tsx` - Dropdown for level
- `LogDateRangeFilter.tsx` - Date range picker
- `LogSearchInput.tsx` - Search input

**Lists:**
- `LogsList.tsx` - Paginated log list
- `LogRow.tsx` - Individual log row
- `EmailSendLogsList.tsx` - Sending-specific list
- `BounceLogsList.tsx` - Bounce-specific list
- `ServerLogsList.tsx` - Server connection logs

**Detail:**
- `LogDetailModal.tsx` - Log detail modal
- `EmailLogDetail.tsx` - Email send log details
- `ErrorLogDetail.tsx` - Error details with suggestions
- `BounceLogDetail.tsx` - Bounce details

**Indicators:**
- `LogLevelBadge.tsx` - info/warning/error badge
- `LogTypeBadge.tsx` - Log type indicator
- `SendStatusBadge.tsx` - sent/failed/bounced

**Export:**
- `LogExportButton.tsx` - Export to CSV trigger

---

## Log Retention

```typescript
// Default retention periods
const LOG_RETENTION = {
  info: 30,      // 30 days
  warning: 90,   // 90 days
  error: 180,    // 180 days
};

// Cleanup job runs daily
interface LogCleanupJob {
  workspaceId: string;
  retentionDays: number;
}
```

---

## Implementation Order

1. **Database Schema**
   - Create Prisma models for Log, EmailSendLog, ServerConnectionLog, BounceLog
   - Add indexes for efficient querying
   - Run migration

2. **Logging Service**
   - `services/logging.service.ts` - Central logging service
   - Create log entries from various parts of the app
   - Structured logging with metadata

3. **Backend API**
   - `routes/logs.ts`
   - `controllers/logs.controller.ts`
   - `services/log-query.service.ts` - Filtering and pagination
   - `repositories/log.repository.ts`

4. **Background Workers**
   - `workers/log-cleanup.worker.ts` - Retention enforcement
   - `workers/bounce-processor.worker.ts` - Process bounce notifications

5. **Frontend UI**
   - Logs page with filters
   - Log list with pagination
   - Log detail modal
   - Export functionality

6. **Real-time Streaming (optional)**
   - WebSocket endpoint for live log streaming
   - Real-time log updates on page

---

## Testing Checklist

- [ ] Email send logs are created on send
- [ ] Failed sends are logged with error details
- [ ] Bounce logs are created and categorized
- [ ] Server connection events are logged
- [ ] Log filtering works correctly
- [ ] Log search finds relevant entries
- [ ] Log pagination works
- [ ] Log export generates valid CSV
- [ ] Log detail modal shows all information
- [ ] Error logs show suggested actions
- [ ] Log retention cleanup works
- [ ] Real-time log streaming works (if implemented)
