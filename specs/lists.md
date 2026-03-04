# Lists Feature Spec

**Module Owner:** This session
**Status:** Mostly Complete
**Dependencies:** settings.md (workspace context)
**Sidebar Section:** Sales Center

---

## Implementation Status

### Completed
- [x] List CRUD (create, rename, delete)
- [x] CSV file upload with drag-and-drop
- [x] Column mapping UI
- [x] Lead deduplication (within list, global)
- [x] Lead categories/tags
- [x] Global block list management
- [x] Unsubscribe list management
- [x] Lead status tracking
- [x] Lead search and filtering
- [x] Bulk delete action
- [x] Lead detail view (`LeadDetailModal` with activity timeline)
- [x] Lists overview page
- [x] List detail view (leads table with status/tags/search/pagination)

### Remaining
- [ ] Export CSV (button exists, handler is empty — no backend route)
- [ ] Bulk move leads between lists (service + hook exist, no UI wired up)
- [ ] Bulk add tags to leads (service + hook exist, no UI wired up)
- [ ] Rename list dialog (state declared, JSX never rendered)
- [ ] "Recents" tab (exists but renders same data as All Lists)

### Key Files

---

## Overview

The Lists module manages contact data for email campaigns. Users can create lists, import leads via CSV, map columns to fields, deduplicate contacts, and manage lead status. This module provides the contact foundation for campaign sending and integrates with the global block list and unsubscribe management.

**Note:** Functionality to be ported from GTM Dialer app.

---

## User Flow

### Flow 1: Import CSV
1. User goes to Lists tab
2. Clicks "+ New List" or selects existing list
3. Clicks "Import CSV"
4. Drags and drops CSV file
5. Maps columns to fields (email, first_name, etc.)
6. System checks for duplicates
7. User reviews and confirms import
8. Leads are added to list

### Flow 2: Manage Leads
1. User opens a list
2. Views all leads with status
3. Searches or filters leads
4. Selects leads for bulk action
5. Applies tag, moves to list, or deletes

### Flow 3: Block/Unsubscribe
1. User receives unsubscribe request
2. Goes to Lists > Block List
3. Adds email/domain to block list
4. Future campaigns skip these contacts

---

## Data Model

### TypeScript Interfaces

```typescript
// List (Contact List)
interface List {
  id: string;
  workspaceId: string;
  name: string;
  description?: string;
  leadCount: number;
  importedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Lead (Contact)
interface Lead {
  id: string;
  workspaceId: string;
  listId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  company?: string;
  phone?: string;
  website?: string;
  location?: string;
  customFields: Record<string, string>;  // up to 20 fields
  tags: string[];
  status: LeadStatus;
  source?: string;                        // csv filename, manual, api
  createdAt: Date;
  updatedAt: Date;
}

type LeadStatus =
  | 'new'           // just imported
  | 'contacted'     // email sent
  | 'opened'        // opened email
  | 'clicked'       // clicked link
  | 'replied'       // replied to email
  | 'bounced'       // hard bounce
  | 'unsubscribed'  // opted out
  | 'blocked';      // on block list

// Lead Activity
interface LeadActivity {
  id: string;
  leadId: string;
  type: 'imported' | 'emailed' | 'opened' | 'clicked' | 'replied' | 'bounced' | 'unsubscribed' | 'status_changed';
  campaignId?: string;
  metadata?: Record<string, any>;
  createdAt: Date;
}

// Block List Entry
interface BlockListEntry {
  id: string;
  workspaceId: string;
  type: 'email' | 'domain';
  value: string;                         // email@example.com or example.com
  reason?: string;
  addedBy?: string;
  createdAt: Date;
}

// Unsubscribe Entry
interface UnsubscribeEntry {
  id: string;
  workspaceId: string;
  email: string;
  campaignId?: string;
  reason?: string;
  unsubscribedAt: Date;
}

// CSV Import Job
interface CsvImportJob {
  id: string;
  workspaceId: string;
  listId: string;
  fileName: string;
  totalRows: number;
  processedRows: number;
  importedCount: number;
  skippedCount: number;
  duplicateCount: number;
  errorCount: number;
  columnMapping: Record<string, string>;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  errors?: ImportError[];
  createdAt: Date;
  completedAt?: Date;
}

interface ImportError {
  row: number;
  error: string;
  data?: Record<string, any>;
}

// Lead Filter
interface LeadFilter {
  listId?: string;
  status?: LeadStatus[];
  tags?: string[];
  search?: string;
  hasEmail?: boolean;
  createdAfter?: Date;
  createdBefore?: Date;
}
```

### Prisma Schema

```prisma
model List {
  id          String    @id @default(cuid())
  workspaceId String
  name        String
  description String?
  leadCount   Int       @default(0)
  importedAt  DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  leads     Lead[]
  imports   CsvImport[]

  @@index([workspaceId])
}

model Lead {
  id           String   @id @default(cuid())
  workspaceId  String
  listId       String
  email        String
  firstName    String?
  lastName     String?
  company      String?
  phone        String?
  website      String?
  location     String?
  customFields Json     @default("{}")
  tags         String[] @default([])
  status       String   @default("new")
  source       String?
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  workspace  Workspace      @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  list       List           @relation(fields: [listId], references: [id], onDelete: Cascade)
  activities LeadActivity[]
  emails     Email[]

  @@unique([workspaceId, listId, email])
  @@index([workspaceId])
  @@index([listId])
  @@index([email])
  @@index([status])
  @@index([tags])
}

model LeadActivity {
  id         String   @id @default(cuid())
  leadId     String
  type       String
  campaignId String?
  metadata   Json     @default("{}")
  createdAt  DateTime @default(now())

  lead Lead @relation(fields: [leadId], references: [id], onDelete: Cascade)

  @@index([leadId])
  @@index([type])
  @@index([createdAt])
}

model BlockListEntry {
  id          String   @id @default(cuid())
  workspaceId String
  type        String
  value       String
  reason      String?
  addedBy     String?
  createdAt   DateTime @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, type, value])
  @@index([workspaceId])
  @@index([value])
}

model UnsubscribeEntry {
  id             String   @id @default(cuid())
  workspaceId    String
  email          String
  campaignId     String?
  reason         String?
  unsubscribedAt DateTime @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, email])
  @@index([workspaceId])
  @@index([email])
}

model CsvImport {
  id            String    @id @default(cuid())
  workspaceId   String
  listId        String
  fileName      String
  totalRows     Int       @default(0)
  processedRows Int       @default(0)
  importedCount Int       @default(0)
  skippedCount  Int       @default(0)
  duplicateCount Int      @default(0)
  errorCount    Int       @default(0)
  columnMapping Json      @default("{}")
  status        String    @default("pending")
  errors        Json      @default("[]")
  createdAt     DateTime  @default(now())
  completedAt   DateTime?

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  list      List      @relation(fields: [listId], references: [id], onDelete: Cascade)

  @@index([workspaceId])
  @@index([listId])
  @@index([status])
}
```

---

## API Endpoints

### Smartlead Reference

| Smartlead Endpoint | SMTP INFRA Equivalent |
|--------------------|----------------------|
| `POST /api/v1/campaigns/{id}/leads` | `POST /api/v1/lists/:id/leads` |
| `GET /api/v1/campaigns/{id}/leads` | `GET /api/v1/lists/:id/leads` |
| `GET /api/v1/leads/?email=` | `GET /api/v1/leads/search?email=` |
| `POST /api/v1/leads/add-domain-block-list` | `POST /api/v1/block-list` |
| `GET /api/v1/leads/fetch-categories` | `GET /api/v1/lists/tags` |

### Lists

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/lists` | List all lists in workspace |
| POST | `/api/v1/lists` | Create new list |
| GET | `/api/v1/lists/:id` | Get list details |
| PATCH | `/api/v1/lists/:id` | Update list (name, description) |
| DELETE | `/api/v1/lists/:id` | Delete list and all leads |
| GET | `/api/v1/lists/:id/leads` | Get leads in list |
| POST | `/api/v1/lists/:id/leads` | Add leads to list |
| DELETE | `/api/v1/lists/:id/leads` | Remove leads from list |

### Leads

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/leads` | Search/filter leads across lists |
| GET | `/api/v1/leads/:id` | Get lead details |
| PATCH | `/api/v1/leads/:id` | Update lead |
| DELETE | `/api/v1/leads/:id` | Delete lead |
| POST | `/api/v1/leads/:id/tags` | Add tags to lead |
| DELETE | `/api/v1/leads/:id/tags` | Remove tags from lead |
| POST | `/api/v1/leads/bulk` | Bulk operations (delete, tag, move) |
| GET | `/api/v1/leads/search` | Search leads by email |
| GET | `/api/v1/leads/:id/activity` | Get lead activity history |

### CSV Import

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/lists/:id/import` | Upload CSV for import |
| GET | `/api/v1/lists/:id/import/:importId` | Get import status |
| POST | `/api/v1/lists/:id/import/:importId/confirm` | Confirm and execute import |
| DELETE | `/api/v1/lists/:id/import/:importId` | Cancel import |

### Block List

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/block-list` | Get block list entries |
| POST | `/api/v1/block-list` | Add to block list |
| DELETE | `/api/v1/block-list/:id` | Remove from block list |
| POST | `/api/v1/block-list/bulk` | Bulk add to block list |

### Unsubscribes

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/unsubscribes` | Get unsubscribe list |
| POST | `/api/v1/unsubscribes` | Add unsubscribe |
| DELETE | `/api/v1/unsubscribes/:id` | Remove unsubscribe (re-subscribe) |

### Tags

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/lists/tags` | Get all tags used in workspace |

---

## UI Components

### Lists Overview Page

```
┌─────────────────────────────────────────────────────────────────┐
│  Lists                                            [+ New List]   │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─ Search ────────────────────────────────────────────────────┐│
│  │ 🔍 Search lists...                                           ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Name             │ Leads   │ Last Import  │ Created │ Act │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ January Outreach │ 5,234   │ 2 days ago   │ Jan 1   │ [→] │  │
│  │ Q1 Prospects     │ 12,891  │ 1 week ago   │ Dec 15  │ [→] │  │
│  │ Webinar Leads    │ 892     │ --           │ Jan 10  │ [→] │  │
│  │ Re-engagement    │ 3,456   │ 3 days ago   │ Jan 5   │ [→] │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  [Block List (45)]  [Unsubscribes (123)]                        │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### List Detail Page

```
┌─────────────────────────────────────────────────────────────────┐
│  ← Lists                                                         │
│                                                                  │
│  January Outreach                                  [Import CSV]  │
│  5,234 leads • Last import: 2 days ago                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─ Filters ───────────────────────────────────────────────────┐│
│  │                                                              ││
│  │  Status          Tags              Search                    ││
│  │  ┌──────────┐   ┌──────────┐      ┌─────────────────────┐   ││
│  │  │ All    ▼ │   │ All    ▼ │      │ 🔍 Search leads... │   ││
│  │  └──────────┘   └──────────┘      └─────────────────────┘   ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Bulk Actions ──────────────────────────────────────────────┐│
│  │  [☐] Select all    [Add Tag]  [Move to List]  [Delete]      ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ [☐]│ Email            │ Name       │ Company  │ Status │Act│  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ [☐]│ john@corp.com    │ John Smith │ Corp Inc │ ● New  │[→]│  │
│  │ [☐]│ jane@biz.com     │ Jane Doe   │ Biz LLC  │ ◐ Sent │[→]│  │
│  │ [☐]│ bob@startup.io   │ Bob Wilson │ Startup  │ ✓ Reply│[→]│  │
│  │ [☐]│ alice@tech.com   │ Alice Chen │ TechCo   │ ✗ Bnce │[→]│  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│                    [← Prev]  Page 1 of 105  [Next →]            │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### CSV Import Modal - Step 1: Upload

```
┌─────────────────────────────────────────────────────────────────┐
│  Import CSV                                               [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Step 1 of 3: Upload File                                       │
│                                                                  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                                                              ││
│  │                                                              ││
│  │                   📄 Drag and drop CSV file                 ││
│  │                        or click to browse                    ││
│  │                                                              ││
│  │                                                              ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  Supported format: .csv (max 100,000 rows)                      │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                                        [Cancel]  │
└─────────────────────────────────────────────────────────────────┘
```

### CSV Import Modal - Step 2: Map Columns

```
┌─────────────────────────────────────────────────────────────────┐
│  Import CSV                                               [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Step 2 of 3: Map Columns                                       │
│                                                                  │
│  File: leads_january.csv (5,234 rows)                           │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ CSV Column       │ Map To               │ Preview          │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ email_address    │ ┌─────────────────┐  │ john@example.com │  │
│  │                  │ │ Email *       ▼ │  │                  │  │
│  │                  │ └─────────────────┘  │                  │  │
│  │ first            │ ┌─────────────────┐  │ John             │  │
│  │                  │ │ First Name    ▼ │  │                  │  │
│  │                  │ └─────────────────┘  │                  │  │
│  │ last             │ ┌─────────────────┐  │ Smith            │  │
│  │                  │ │ Last Name     ▼ │  │                  │  │
│  │                  │ └─────────────────┘  │                  │  │
│  │ company_name     │ ┌─────────────────┐  │ Acme Corp        │  │
│  │                  │ │ Company       ▼ │  │                  │  │
│  │                  │ └─────────────────┘  │                  │  │
│  │ title            │ ┌─────────────────┐  │ CEO              │  │
│  │                  │ │ Custom: title ▼ │  │                  │  │
│  │                  │ └─────────────────┘  │                  │  │
│  │ industry         │ ┌─────────────────┐  │ Technology       │  │
│  │                  │ │ Skip column   ▼ │  │                  │  │
│  │                  │ └─────────────────┘  │                  │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  * Required field                                                │
│                                                                  │
│  ┌─ Deduplication ─────────────────────────────────────────────┐│
│  │  [✓] Skip duplicates within this list                       ││
│  │  [✓] Skip leads already in other lists                      ││
│  │  [✓] Skip leads on block list                               ││
│  │  [✓] Skip unsubscribed leads                                ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                      [Back]  [Review Import]     │
└─────────────────────────────────────────────────────────────────┘
```

### CSV Import Modal - Step 3: Review

```
┌─────────────────────────────────────────────────────────────────┐
│  Import CSV                                               [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Step 3 of 3: Review Import                                     │
│                                                                  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │                                                              ││
│  │  ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌───────────┐   ││
│  │  │   5,234   │ │   4,891   │ │    298    │ │    45     │   ││
│  │  │Total Rows │ │To Import  │ │Duplicates │ │  Blocked  │   ││
│  │  └───────────┘ └───────────┘ └───────────┘ └───────────┘   ││
│  │                                                              ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  Preview (first 5 rows):                                        │
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Email             │ First    │ Last    │ Company          │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ john@example.com  │ John     │ Smith   │ Acme Corp        │  │
│  │ jane@corp.com     │ Jane     │ Doe     │ Corp Inc         │  │
│  │ bob@startup.io    │ Bob      │ Wilson  │ Startup LLC      │  │
│  │ alice@tech.com    │ Alice    │ Chen    │ TechCo           │  │
│  │ mike@biz.com      │ Mike     │ Johnson │ Biz Inc          │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│                                [Back]  [Import 4,891 Leads]      │
└─────────────────────────────────────────────────────────────────┘
```

### Lead Detail Modal

```
┌─────────────────────────────────────────────────────────────────┐
│  Lead Details                                             [×]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  john@example.com                               Status: ● New    │
│  John Smith • Acme Corp                                          │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Contact Information                                             │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  Email:      john@example.com                                    │
│  Phone:      +1 555-123-4567                                     │
│  Company:    Acme Corp                                           │
│  Website:    acmecorp.com                                        │
│  Location:   New York, NY                                        │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Custom Fields                                                   │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  Title:      CEO                                                 │
│  Industry:   Technology                                          │
│  Size:       50-100 employees                                    │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Tags                                                            │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  [VIP] [Decision Maker] [Hot Lead]               [+ Add Tag]    │
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│  Activity                                                        │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  • Jan 15 - Imported from leads_january.csv                     │
│  • Jan 16 - Added to campaign "January Outreach"                │
│  • Jan 16 - Email sent                                          │
│  • Jan 17 - Email opened                                        │
│                                                                  │
├─────────────────────────────────────────────────────────────────┤
│  [Block Lead]  [Unsubscribe]           [Edit]  [Delete]  [Close]│
└─────────────────────────────────────────────────────────────────┘
```

### Components List

**Pages:**
- `ListsPage.tsx` - Lists overview
- `ListDetailPage.tsx` - Individual list with leads

**List Components:**
- `ListsTable.tsx` - Table of all lists
- `ListRow.tsx` - Individual list row
- `CreateListModal.tsx` - New list modal
- `ListSettingsModal.tsx` - Edit list settings

**Lead Components:**
- `LeadsTable.tsx` - Paginated leads table
- `LeadRow.tsx` - Individual lead row
- `LeadDetailModal.tsx` - Lead details and activity
- `LeadStatusBadge.tsx` - Status indicator
- `LeadTagsList.tsx` - Tags display and edit

**Import Components:**
- `CsvImportModal.tsx` - Multi-step import wizard
- `CsvUploadStep.tsx` - File upload dropzone
- `CsvMappingStep.tsx` - Column mapping
- `CsvReviewStep.tsx` - Import preview
- `ColumnMappingRow.tsx` - Individual column mapper
- `ImportProgressBar.tsx` - Import progress

**Filter Components:**
- `LeadFilters.tsx` - Filter bar
- `StatusFilter.tsx` - Status dropdown
- `TagFilter.tsx` - Tag selector
- `LeadSearchInput.tsx` - Search input

**Bulk Actions:**
- `BulkActionsBar.tsx` - Actions when leads selected
- `AddTagModal.tsx` - Bulk tag modal
- `MoveToListModal.tsx` - Move leads modal

**Block/Unsubscribe:**
- `BlockListPage.tsx` - Block list management
- `UnsubscribeListPage.tsx` - Unsubscribe management
- `AddToBlockListModal.tsx` - Add block entry

---

## Implementation Order

1. **Database Schema**
   - Create Prisma models for List, Lead, LeadActivity, BlockListEntry, UnsubscribeEntry, CsvImport
   - Run migration

2. **Backend API - Lists**
   - `routes/lists.ts`
   - `controllers/lists.controller.ts`
   - `services/list.service.ts`
   - `repositories/list.repository.ts`

3. **Backend API - Leads**
   - `routes/leads.ts`
   - `controllers/leads.controller.ts`
   - `services/lead.service.ts`
   - `services/deduplication.service.ts`
   - `repositories/lead.repository.ts`

4. **CSV Import**
   - `services/csv-import.service.ts`
   - `workers/csv-import.worker.ts`
   - File upload handling

5. **Block List & Unsubscribes**
   - `routes/block-list.ts`
   - `routes/unsubscribes.ts`
   - `services/block-list.service.ts`

6. **Frontend UI**
   - Lists overview page
   - List detail with leads table
   - CSV import wizard
   - Lead detail modal
   - Block list management

---

## Testing Checklist

- [ ] User can create a new list
- [ ] User can upload CSV file
- [ ] Column mapping UI works correctly
- [ ] Deduplication identifies duplicates
- [ ] Import creates leads correctly
- [ ] Import skips blocked/unsubscribed
- [ ] Lead search works
- [ ] Lead filtering by status works
- [ ] Bulk tag action works
- [ ] Bulk move action works
- [ ] Bulk delete action works
- [ ] Lead detail shows activity
- [ ] Tags can be added/removed
- [ ] Block list entries are created
- [ ] Unsubscribe entries are created
- [ ] Future imports respect block/unsubscribe
