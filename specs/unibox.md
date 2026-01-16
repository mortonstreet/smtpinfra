# Uni Box Feature Spec

**Module Owner:** This session
**Status:** Implemented
**Dependencies:** servers.md (inboxes), campaigns.md (emails)
**Sidebar Section:** Sales Center

---

## Implementation Status

### Implemented
- [x] Unified inbox view (all emails across inboxes)
- [x] Inbox/Replies/Sent tabs
- [x] Email thread view by contact
- [x] Quick reply functionality
- [x] Mark as read/unread
- [x] Archive emails
- [x] Star/flag important emails
- [x] Search across all emails
- [x] Filter by inbox, campaign, status
- [x] Bulk actions (mark read, archive)
- [x] Email detail view
- [x] Reply composition with spintax
- [x] Real-time new email notifications via Pusher
- [x] Lead context sidebar
- [x] IMAP email ingestion worker

### Not Implemented
(All features implemented)

### Key Files

**Database:**
- `shared/db/prisma/schema.prisma` - InboundEmail, EmailThread, ReplyDraft models

**Shared Types:**
- `shared/types/src/requests/unibox.ts` - Request/response types
- `shared/types/src/pusher.ts` - Real-time notification types
- `shared/db/src/types.ts` - DB types (DBInboundEmail, DBEmailThread, DBReplyDraft)

**Backend:**
- `backend/src/repositories/unibox.repository.ts` - Database queries
- `backend/src/services/unibox.service.ts` - Business logic
- `backend/src/api/controllers/unibox.controller.ts` - Request handlers
- `backend/src/api/routes/unibox.ts` - API routes
- `backend/src/queues/imap.queue.ts` - IMAP sync job queue
- `backend/src/queues/imap.worker.ts` - IMAP email ingestion worker
- `backend/src/clients/pusher.client.ts` - Real-time notifications

**Frontend:**
- `frontend/app/dashboard/unibox/page.tsx` - Main page
- `frontend/hooks/api/useUnibox.ts` - Data fetching hooks
- `frontend/hooks/useUniboxPusher.ts` - Real-time notification hook
- `frontend/lib/spintax.ts` - Spintax parsing/validation utilities
- `frontend/components/unibox/UniboxLayout.tsx` - Layout with tabs
- `frontend/components/unibox/ThreadList.tsx` - Thread list view
- `frontend/components/unibox/ThreadDetail.tsx` - Thread detail with lead sidebar
- `frontend/components/unibox/ReplyComposer.tsx` - Reply editor with spintax
- `frontend/components/unibox/SpintaxToolbar.tsx` - Spintax insertion toolbar
- `frontend/components/unibox/LeadContextSidebar.tsx` - Lead info sidebar
- `frontend/components/unibox/UniboxFilters.tsx` - Search and filters
- `frontend/components/unibox/UniboxStats.tsx` - Statistics display

---

## Overview

The Uni Box (Unified Inbox) provides a central location to view and manage all email communications across all connected inboxes. Users can see incoming replies, sent emails, and full email threads with contacts. This enables efficient response management and follow-up without switching between multiple email accounts.

---

## User Flow

### Flow 1: Check Replies
1. User goes to Uni Box tab
2. Sees list of recent emails (default: Replies view)
3. Scans new replies from leads
4. Clicks on a reply to view thread
5. Responds directly from the app

### Flow 2: Search for Contact
1. User searches for a specific email/contact
2. Finds all threads with that contact
3. Views full conversation history
4. Sees which campaigns they were part of

### Flow 3: Bulk Management
1. User views all unread emails
2. Selects multiple emails
3. Marks as read or archives
4. Inbox is organized

---

## Data Model

### TypeScript Interfaces

```typescript
// Unified Email View (combines inbox and sent)
interface UnifiedEmail {
  id: string;
  workspaceId: string;
  inboxId: string;
  threadId: string;               // groups emails in same thread
  direction: 'inbound' | 'outbound';
  fromAddress: string;
  toAddress: string;
  subject: string;
  bodyPreview: string;            // first 200 chars
  bodyHtml?: string;
  bodyText: string;
  campaignId?: string;
  leadId?: string;
  isRead: boolean;
  isStarred: boolean;
  isArchived: boolean;
  receivedAt: Date;
  createdAt: Date;
}

// Email Thread (conversation with a contact)
interface EmailThread {
  id: string;
  workspaceId: string;
  contactEmail: string;
  contactName?: string;
  lastEmailAt: Date;
  emailCount: number;
  unreadCount: number;
  isStarred: boolean;
  isArchived: boolean;
  leadId?: string;
  campaignIds: string[];          // campaigns this contact is in
  emails: UnifiedEmail[];
}

// Reply Draft
interface ReplyDraft {
  id: string;
  workspaceId: string;
  threadId: string;
  inboxId: string;
  toAddress: string;
  subject: string;
  body: string;
  inReplyTo?: string;             // message ID
  createdAt: Date;
  updatedAt: Date;
}

// Email Filter
interface EmailFilter {
  view: 'all' | 'inbox' | 'replies' | 'sent' | 'starred' | 'archived';
  inboxId?: string;
  campaignId?: string;
  isRead?: boolean;
  search?: string;
  startDate?: Date;
  endDate?: Date;
}

// Inbox Stats
interface InboxEmailStats {
  inboxId: string;
  inboxEmail: string;
  totalEmails: number;
  unreadCount: number;
  repliesCount: number;
  sentCount: number;
}
```

### Prisma Schema

```prisma
model InboundEmail {
  id           String    @id @default(cuid())
  workspaceId  String
  inboxId      String
  threadId     String
  fromAddress  String
  toAddress    String
  subject      String
  bodyPreview  String
  bodyHtml     String?   @db.Text
  bodyText     String    @db.Text
  messageId    String?
  inReplyTo    String?
  campaignId   String?
  leadId       String?
  isRead       Boolean   @default(false)
  isStarred    Boolean   @default(false)
  isArchived   Boolean   @default(false)
  receivedAt   DateTime
  createdAt    DateTime  @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  inbox     Inbox     @relation(fields: [inboxId], references: [id], onDelete: Cascade)
  campaign  Campaign? @relation(fields: [campaignId], references: [id], onDelete: SetNull)
  lead      Lead?     @relation(fields: [leadId], references: [id], onDelete: SetNull)

  @@index([workspaceId])
  @@index([inboxId])
  @@index([threadId])
  @@index([fromAddress])
  @@index([campaignId])
  @@index([leadId])
  @@index([isRead])
  @@index([isArchived])
  @@index([receivedAt])
}

model EmailThread {
  id           String   @id @default(cuid())
  workspaceId  String
  contactEmail String
  contactName  String?
  lastEmailAt  DateTime
  emailCount   Int      @default(0)
  unreadCount  Int      @default(0)
  isStarred    Boolean  @default(false)
  isArchived   Boolean  @default(false)
  leadId       String?
  campaignIds  String[] @default([])
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  lead      Lead?     @relation(fields: [leadId], references: [id], onDelete: SetNull)

  @@unique([workspaceId, contactEmail])
  @@index([workspaceId])
  @@index([leadId])
  @@index([lastEmailAt])
  @@index([isArchived])
}

model ReplyDraft {
  id          String   @id @default(cuid())
  workspaceId String
  threadId    String
  inboxId     String
  toAddress   String
  subject     String
  body        String   @db.Text
  inReplyTo   String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  inbox     Inbox     @relation(fields: [inboxId], references: [id], onDelete: Cascade)

  @@index([workspaceId])
  @@index([threadId])
}
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/unibox/threads` | List email threads |
| GET | `/api/v1/unibox/threads/:id` | Get thread with all emails |
| PATCH | `/api/v1/unibox/threads/:id` | Update thread (star, archive) |
| GET | `/api/v1/unibox/emails` | List emails with filtering |
| GET | `/api/v1/unibox/emails/:id` | Get email details |
| PATCH | `/api/v1/unibox/emails/:id` | Update email (read, star, archive) |
| POST | `/api/v1/unibox/emails/bulk` | Bulk update emails |
| POST | `/api/v1/unibox/reply` | Send reply |
| GET | `/api/v1/unibox/drafts` | List reply drafts |
| POST | `/api/v1/unibox/drafts` | Save reply draft |
| DELETE | `/api/v1/unibox/drafts/:id` | Delete draft |
| GET | `/api/v1/unibox/stats` | Get inbox statistics |
| GET | `/api/v1/unibox/search` | Search emails |

### Query Parameters

```typescript
// GET /api/v1/unibox/threads
{
  view?: 'all' | 'inbox' | 'replies' | 'sent' | 'starred' | 'archived';
  inboxId?: string;
  campaignId?: string;
  isRead?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}
```

---

## UI Components

### Uni Box Main Page

```
┌─────────────────────────────────────────────────────────────────┐
│  Uni Box                                                         │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  [All]  [Inbox]  [Replies (12)]  [Sent]  [Starred]  [Archived]  │
│                                                                  │
│  ┌─ Filters ───────────────────────────────────────────────────┐│
│  │  Inbox: [All Inboxes ▼]  Campaign: [All ▼]  [🔍 Search...]  ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─────────────────────────────────┬───────────────────────────┐│
│  │  THREADS                        │  THREAD DETAIL            ││
│  │                                 │                           ││
│  │  ┌───────────────────────────┐ │  john@example.com         ││
│  │  │ ● john@example.com       │ │  John Smith • Acme Corp    ││
│  │  │   Re: Quick question...  │ │                           ││
│  │  │   Thanks for reaching... │ │  ┌─ Campaign ────────────┐ ││
│  │  │   2 hours ago        (3) │ │  │ January Outreach      │ ││
│  │  └───────────────────────────┘ │  └──────────────────────┘ ││
│  │                                 │                           ││
│  │  ┌───────────────────────────┐ │  ┌─ Thread ─────────────┐ ││
│  │  │   jane@corp.com          │ │  │                       │ ││
│  │  │   Re: Partnership        │ │  │  You (sales@acme.com) │ ││
│  │  │   Let me check with...   │ │  │  Jan 15, 9:30 AM      │ ││
│  │  │   5 hours ago        (2) │ │  │                       │ ││
│  │  └───────────────────────────┘ │  │  Hi John,             │ ││
│  │                                 │  │                       │ ││
│  │  ┌───────────────────────────┐ │  │  I noticed Acme Corp  │ ││
│  │  │   bob@startup.io         │ │  │  and wanted to reach  │ ││
│  │  │   Interested in demo     │ │  │  out about...         │ ││
│  │  │   Yes, let's schedule... │ │  │                       │ ││
│  │  │   Yesterday          (4) │ │  │  Best, Sarah          │ ││
│  │  └───────────────────────────┘ │  │                       │ ││
│  │                                 │  ├───────────────────────┤ ││
│  │  ┌───────────────────────────┐ │  │                       │ ││
│  │  │   alice@tech.com         │ │  │  John Smith           │ ││
│  │  │   Following up           │ │  │  Jan 15, 2:45 PM      │ ││
│  │  │   Sorry for delay...     │ │  │                       │ ││
│  │  │   2 days ago         (1) │ │  │  Hi Sarah,            │ ││
│  │  └───────────────────────────┘ │  │                       │ ││
│  │                                 │  │  Thanks for reaching  │ ││
│  │                                 │  │  out! I'd love to     │ ││
│  │                                 │  │  learn more about...  │ ││
│  │                                 │  │                       │ ││
│  │                                 │  │  Best, John           │ ││
│  │                                 │  │                       │ ││
│  │                                 │  └───────────────────────┘ ││
│  │                                 │                           ││
│  │                                 │  ┌─ Reply ─────────────┐ ││
│  │                                 │  │                     │ ││
│  │                                 │  │ Type your reply...  │ ││
│  │                                 │  │                     │ ││
│  │                                 │  │          [Send ▶]   │ ││
│  │                                 │  └─────────────────────┘ ││
│  └─────────────────────────────────┴───────────────────────────┘│
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Thread List Item

```
┌───────────────────────────────────────────────────────────────┐
│ ● john@example.com                              ★  2 hours ago│
│   Re: Quick question about Acme Corp                       (3)│
│   Thanks for reaching out! I'd be happy to discuss...        │
└───────────────────────────────────────────────────────────────┘

● = unread
★ = starred
(3) = email count in thread
```

### Thread Detail View

```
┌─────────────────────────────────────────────────────────────────┐
│  john@example.com                                 [★] [Archive] │
│  John Smith • Acme Corp                                         │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─ Lead Info ─────────────────────────────────────────────────┐│
│  │  Campaign: January Outreach                                 ││
│  │  Status: Replied                                            ││
│  │  Added: Jan 10, 2026                                        ││
│  │                                                    [View →] ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  ┌─ Email ─────────────────────────────────────────────────────┐│
│  │  From: sales@acme.com (You)                                 ││
│  │  To: john@example.com                                       ││
│  │  Date: January 15, 2026 9:30 AM                             ││
│  │                                                              ││
│  │  Subject: Quick question about Acme Corp                    ││
│  │                                                              ││
│  │  ─────────────────────────────────────────────────────────  ││
│  │                                                              ││
│  │  Hi John,                                                   ││
│  │                                                              ││
│  │  I noticed Acme Corp and wanted to reach out about our      ││
│  │  platform that helps companies like yours...                ││
│  │                                                              ││
│  │  Would you be open to a quick 15-minute call this week?     ││
│  │                                                              ││
│  │  Best,                                                       ││
│  │  Sarah                                                       ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Email ─────────────────────────────────────────────────────┐│
│  │  From: john@example.com                                     ││
│  │  To: sales@acme.com                                         ││
│  │  Date: January 15, 2026 2:45 PM                      [Reply]││
│  │                                                              ││
│  │  Subject: Re: Quick question about Acme Corp                ││
│  │                                                              ││
│  │  ─────────────────────────────────────────────────────────  ││
│  │                                                              ││
│  │  Hi Sarah,                                                  ││
│  │                                                              ││
│  │  Thanks for reaching out! I'd be happy to learn more        ││
│  │  about your platform.                                        ││
│  │                                                              ││
│  │  I'm free Thursday afternoon if that works for you?         ││
│  │                                                              ││
│  │  Best,                                                       ││
│  │  John                                                        ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  ┌─ Reply ─────────────────────────────────────────────────────┐│
│  │                                                              ││
│  │  From: [sales@acme.com                               ▼]     ││
│  │                                                              ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ Hi John,                                                │││
│  │  │                                                          │││
│  │  │ Thursday works great! How about 2pm EST?                │││
│  │  │                                                          │││
│  │  │ Here's my calendar link: ...                            │││
│  │  │                                                          │││
│  │  │ Best,                                                    │││
│  │  │ Sarah                                                    │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  │  [Save Draft]                              [Send Reply ▶]   ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Reply Composer

```
┌─────────────────────────────────────────────────────────────────┐
│  Reply to john@example.com                                       │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  From:                                                           │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ sales@acme.com                                           ▼  ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  Subject: Re: Quick question about Acme Corp                    │
│                                                                  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ B I U  │  Link  │  {{}} Merge Field                         ││
│  ├─────────────────────────────────────────────────────────────┤│
│  │                                                              ││
│  │ Hi John,                                                    ││
│  │                                                              ││
│  │ Thursday works great! How about 2pm EST?                    ││
│  │                                                              ││
│  │ Here's my calendar link: calendly.com/sarah                 ││
│  │                                                              ││
│  │ Looking forward to chatting!                                ││
│  │                                                              ││
│  │ Best,                                                        ││
│  │ Sarah                                                        ││
│  │                                                              ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ─────────────────────────────────────────────────────────────  │
│                                                                  │
│  ▼ Original Message                                             │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ On Jan 15, 2026, john@example.com wrote:                    ││
│  │                                                              ││
│  │ > Hi Sarah,                                                 ││
│  │ >                                                           ││
│  │ > Thanks for reaching out! I'd be happy to learn more...   ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│  [Save Draft]                              [Send Reply ▶]        │
└─────────────────────────────────────────────────────────────────┘
```

### Inbox Stats Sidebar

```
┌─────────────────────────────────────────────────────────────────┐
│  ┌─ Inbox Stats ───────────────────────────────────────────────┐│
│  │                                                              ││
│  │  All Inboxes                                                ││
│  │  ┌───────────────────────────────────────────────────────┐  ││
│  │  │ Unread: 12  │  Replies: 45  │  Sent: 234             │  ││
│  │  └───────────────────────────────────────────────────────┘  ││
│  │                                                              ││
│  │  By Inbox:                                                  ││
│  │  • sales@acme.com      8 unread                             ││
│  │  • john@acme.com       3 unread                             ││
│  │  • support@acme.com    1 unread                             ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### Components List

**Pages:**
- `UniBoxPage.tsx` - Main unified inbox page

**Layout:**
- `UniBoxLayout.tsx` - Two-panel layout
- `ThreadListPanel.tsx` - Left panel thread list
- `ThreadDetailPanel.tsx` - Right panel detail

**Thread List:**
- `ThreadList.tsx` - List of email threads
- `ThreadListItem.tsx` - Individual thread row
- `ThreadStatusIndicator.tsx` - Unread/starred badges
- `ThreadListFilters.tsx` - View tabs and filters

**Thread Detail:**
- `ThreadDetail.tsx` - Full thread view
- `EmailMessage.tsx` - Individual email in thread
- `EmailHeader.tsx` - From/To/Date header
- `EmailBody.tsx` - Email content display
- `LeadInfoCard.tsx` - Associated lead info

**Reply:**
- `ReplyComposer.tsx` - Reply editor
- `ReplyToolbar.tsx` - Formatting options
- `InboxSelector.tsx` - Select reply-from inbox
- `OriginalMessage.tsx` - Quote original message

**Actions:**
- `ThreadActions.tsx` - Star, archive, delete
- `BulkActions.tsx` - Multi-select actions
- `MarkAsReadButton.tsx` - Mark read/unread

**Stats:**
- `InboxStatsCard.tsx` - Inbox statistics
- `UnreadBadge.tsx` - Unread count badge

---

## Email Fetching

```typescript
// IMAP sync worker
interface ImapSyncJob {
  inboxId: string;
  lastSyncAt?: Date;
}

// Fetch new emails via IMAP
async function syncInboxEmails(inboxId: string) {
  const inbox = await getInbox(inboxId);
  const imap = await connectImap(inbox.imapCredentials);

  // Get new emails since last sync
  const emails = await imap.fetchSince(inbox.lastSyncAt);

  for (const email of emails) {
    // Check if this is a reply to a campaign email
    const originalEmail = await findOriginalEmail(email.inReplyTo);

    // Create inbound email record
    await createInboundEmail({
      workspaceId: inbox.workspaceId,
      inboxId: inbox.id,
      threadId: getOrCreateThreadId(email),
      fromAddress: email.from,
      toAddress: email.to,
      subject: email.subject,
      bodyHtml: email.html,
      bodyText: email.text,
      messageId: email.messageId,
      inReplyTo: email.inReplyTo,
      campaignId: originalEmail?.campaignId,
      leadId: originalEmail?.leadId,
      receivedAt: email.date
    });

    // Update thread stats
    await updateThreadStats(threadId);

    // Update lead status if campaign reply
    if (originalEmail?.leadId) {
      await updateLeadStatus(originalEmail.leadId, 'replied');
    }
  }

  // Update last sync time
  await updateInboxSyncTime(inboxId);
}
```

---

## Implementation Order

1. **Database Schema**
   - Create Prisma models for InboundEmail, EmailThread, ReplyDraft
   - Run migration

2. **Email Ingestion**
   - `workers/imap-sync.worker.ts` - Fetch emails via IMAP
   - `services/email-ingestion.service.ts` - Process incoming emails
   - Thread detection and grouping

3. **Backend API**
   - `routes/unibox.ts`
   - `controllers/unibox.controller.ts`
   - `services/unibox.service.ts`
   - `services/reply.service.ts`
   - `repositories/unibox.repository.ts`

4. **Reply Sending**
   - Reply composition
   - Send via SMTP
   - Update thread

5. **Frontend UI**
   - Two-panel layout
   - Thread list with tabs
   - Thread detail view
   - Reply composer
   - Real-time updates

---

## Testing Checklist

- [ ] Emails are fetched from IMAP
- [ ] Emails are grouped into threads
- [ ] Replies to campaigns are linked to leads
- [ ] Thread list shows correctly
- [ ] Unread count updates correctly
- [ ] Mark as read works
- [ ] Mark as unread works
- [ ] Star/unstar works
- [ ] Archive/unarchive works
- [ ] Search finds emails
- [ ] Filter by inbox works
- [ ] Filter by campaign works
- [ ] Reply composer works
- [ ] Reply is sent via SMTP
- [ ] Reply appears in thread
- [ ] Lead status updates on reply
- [ ] Real-time new email notification
