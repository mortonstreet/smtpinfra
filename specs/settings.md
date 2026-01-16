# Settings Feature Spec

**Module Owner:** This session
**Status:** Implemented
**Dependencies:** None (Foundation layer)
**Sidebar Section:** Settings

---

## Implementation Status

### Implemented
- [x] Multi-tenant workspace architecture (existing Organization model)
- [x] Workspace CRUD (via better-auth organization)
- [x] Workspace switching (via better-auth)
- [x] User invitation system (via better-auth)
- [x] Role-based access control (Owner, Admin, Member)
- [x] Integration credentials management (Instantly, Smartlead)
- [x] API key generation and management
- [x] Global default settings (throttling, timezone, schedule)
- [x] Billing and subscription display
- [x] Settings UI page with tabs

### Not Implemented
- [ ] Data export (GDPR compliance)

### Key Files

**Database:**
- `shared/db/prisma/schema.prisma` - Integration, ApiKey models + Organization.settings field

**Shared Types:**
- `shared/types/src/settings.ts` - WorkspaceSettings, Integration, ApiKey types and request schemas

**Backend:**
- `backend/src/repositories/integration.repository.ts` - Integration database queries
- `backend/src/repositories/api-key.repository.ts` - API key database queries
- `backend/src/repositories/settings.repository.ts` - Workspace settings database queries
- `backend/src/services/settings.service.ts` - Business logic for integrations, API keys, settings
- `backend/src/api/controllers/settings.controller.ts` - Request handlers
- `backend/src/api/routes/settings.ts` - API route definitions

**Frontend:**
- `frontend/lib/config.ts` - ENDPOINTS and QUERY_KEYS for settings APIs
- `frontend/hooks/api/useSettings.ts` - React Query hooks for settings, integrations, API keys
- `frontend/components/ui/Tabs.tsx` - Reusable tabs component
- `frontend/components/settings/GeneralSettingsTab.tsx` - Workspace name, timezone, sending defaults
- `frontend/components/settings/TeamTab.tsx` - Team member management
- `frontend/components/settings/IntegrationsTab.tsx` - Instantly/Smartlead integration cards
- `frontend/components/settings/ApiKeysTab.tsx` - API key creation/revocation
- `frontend/components/settings/BillingTab.tsx` - Subscription and billing display
- `frontend/components/settings/AccountTab.tsx` - Profile and password change
- `frontend/app/dashboard/settings/page.tsx` - Main settings page with tabs

---

## Overview

The Settings module is the foundation layer for SMTP INFRA. It provides multi-tenant workspace management, user access control, integration configuration, and global defaults. Every other feature depends on the tenant/workspace context established here.

---

## User Flow

### Workspace Setup
1. User signs up → default workspace created
2. User lands on Settings page
3. Configures workspace name
4. Adds integration API keys (Instantly, Smartlead)
5. Sets global defaults (timezone, throttling)
6. Invites team members (optional)

### Switching Workspaces
1. User clicks workspace selector in sidebar header
2. Dropdown shows all workspaces user has access to
3. User selects different workspace
4. All data context switches to new workspace

---

## Data Model

### TypeScript Interfaces

```typescript
// Workspace (Tenant)
interface Workspace {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  settings: WorkspaceSettings;
  plan: 'free' | 'starter' | 'pro' | 'enterprise';
  createdAt: Date;
  updatedAt: Date;
}

interface WorkspaceSettings {
  timezone: string;
  defaultThrottlePerInbox: number;      // emails per hour
  defaultDailyLimitPerInbox: number;    // emails per day
  defaultSendingWindow: {
    start: string;  // "09:00"
    end: string;    // "17:00"
  };
  defaultSendingDays: number[];         // 0-6 (Sun-Sat)
}

// User
interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

// Workspace Membership
interface WorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  role: 'owner' | 'admin' | 'user' | 'viewer';
  invitedBy?: string;
  invitedAt?: Date;
  joinedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Integration Credentials
interface Integration {
  id: string;
  workspaceId: string;
  provider: 'instantly' | 'smartlead';
  apiKey: string;           // encrypted
  isActive: boolean;
  lastVerifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// API Key (for external API access)
interface ApiKey {
  id: string;
  workspaceId: string;
  name: string;
  keyHash: string;          // hashed, only shown once on creation
  keyPrefix: string;        // first 8 chars for identification
  lastUsedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
}

// Invitation
interface Invitation {
  id: string;
  workspaceId: string;
  email: string;
  role: 'admin' | 'user' | 'viewer';
  invitedById: string;
  token: string;
  expiresAt: Date;
  acceptedAt?: Date;
  createdAt: Date;
}
```

### Prisma Schema

```prisma
model Workspace {
  id        String   @id @default(cuid())
  name      String
  slug      String   @unique
  ownerId   String
  settings  Json     @default("{}")
  plan      String   @default("free")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  owner        User               @relation("WorkspaceOwner", fields: [ownerId], references: [id])
  members      WorkspaceMember[]
  integrations Integration[]
  apiKeys      ApiKey[]
  invitations  Invitation[]

  // Relations to other features
  servers      Server[]
  domains      Domain[]
  inboxes      Inbox[]
  lists        List[]
  campaigns    Campaign[]

  @@index([ownerId])
  @@index([slug])
}

model User {
  id        String   @id @default(cuid())
  email     String   @unique
  name      String
  avatarUrl String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  ownedWorkspaces  Workspace[]       @relation("WorkspaceOwner")
  memberships      WorkspaceMember[]
  invitationsSent  Invitation[]
}

model WorkspaceMember {
  id          String    @id @default(cuid())
  workspaceId String
  userId      String
  role        String    @default("user")
  invitedBy   String?
  invitedAt   DateTime?
  joinedAt    DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, userId])
  @@index([workspaceId])
  @@index([userId])
}

model Integration {
  id             String    @id @default(cuid())
  workspaceId    String
  provider       String
  apiKey         String    // encrypted
  isActive       Boolean   @default(true)
  lastVerifiedAt DateTime?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, provider])
  @@index([workspaceId])
}

model ApiKey {
  id          String    @id @default(cuid())
  workspaceId String
  name        String
  keyHash     String
  keyPrefix   String
  lastUsedAt  DateTime?
  expiresAt   DateTime?
  createdAt   DateTime  @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)

  @@index([workspaceId])
  @@index([keyPrefix])
}

model Invitation {
  id          String    @id @default(cuid())
  workspaceId String
  email       String
  role        String
  invitedById String
  token       String    @unique
  expiresAt   DateTime
  acceptedAt  DateTime?
  createdAt   DateTime  @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  invitedBy User      @relation(fields: [invitedById], references: [id])

  @@index([workspaceId])
  @@index([token])
  @@index([email])
}
```

---

## API Endpoints

### Workspaces

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/workspaces` | List all workspaces user has access to |
| POST | `/api/v1/workspaces` | Create new workspace |
| GET | `/api/v1/workspaces/:id` | Get workspace details |
| PATCH | `/api/v1/workspaces/:id` | Update workspace (name, settings) |
| DELETE | `/api/v1/workspaces/:id` | Delete workspace (owner only) |

### Members

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/workspaces/:id/members` | List workspace members |
| POST | `/api/v1/workspaces/:id/members/invite` | Send invitation |
| PATCH | `/api/v1/workspaces/:id/members/:memberId` | Update member role |
| DELETE | `/api/v1/workspaces/:id/members/:memberId` | Remove member |

### Invitations

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/invitations` | List pending invitations for current user |
| POST | `/api/v1/invitations/:token/accept` | Accept invitation |
| DELETE | `/api/v1/invitations/:id` | Cancel invitation |

### Integrations

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/workspaces/:id/integrations` | List integrations |
| POST | `/api/v1/workspaces/:id/integrations` | Add integration |
| PATCH | `/api/v1/workspaces/:id/integrations/:provider` | Update integration |
| DELETE | `/api/v1/workspaces/:id/integrations/:provider` | Remove integration |
| POST | `/api/v1/workspaces/:id/integrations/:provider/verify` | Verify API key works |

### API Keys

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/workspaces/:id/api-keys` | List API keys (without full key) |
| POST | `/api/v1/workspaces/:id/api-keys` | Create API key (returns full key once) |
| DELETE | `/api/v1/workspaces/:id/api-keys/:keyId` | Revoke API key |

### Settings

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/workspaces/:id/settings` | Get workspace settings |
| PATCH | `/api/v1/workspaces/:id/settings` | Update workspace settings |

---

## UI Components

### Page Layout

```
┌─────────────────────────────────────────────────────────────────┐
│  Settings                                                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─ Tabs ──────────────────────────────────────────────────────┐│
│  │ [General] [Team] [Integrations] [API Keys] [Billing]        ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ═══════════════════════════════════════════════════════════════│
│                                                                  │
│  GENERAL TAB:                                                    │
│  ┌─ Workspace ─────────────────────────────────────────────────┐│
│  │  Workspace Name                                              ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ My Agency                                                │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  │  Timezone                                                    ││
│  │  ┌─────────────────────────────────────────────────────────┐││
│  │  │ America/New_York (EST)                              ▼   │││
│  │  └─────────────────────────────────────────────────────────┘││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Default Sending Settings ──────────────────────────────────┐│
│  │                                                              ││
│  │  Emails per Hour (per inbox)    Daily Limit (per inbox)     ││
│  │  ┌───────────────────────┐      ┌───────────────────────┐   ││
│  │  │ 30                    │      │ 50                    │   ││
│  │  └───────────────────────┘      └───────────────────────┘   ││
│  │                                                              ││
│  │  Sending Window                                              ││
│  │  ┌───────────┐  to  ┌───────────┐                           ││
│  │  │ 09:00     │      │ 17:00     │                           ││
│  │  └───────────┘      └───────────┘                           ││
│  │                                                              ││
│  │  Sending Days                                                ││
│  │  [x] Mon [x] Tue [x] Wed [x] Thu [x] Fri [ ] Sat [ ] Sun    ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│                                                   [Save Changes] │
└─────────────────────────────────────────────────────────────────┘
```

### Team Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  TEAM TAB:                                                       │
│                                                                  │
│  ┌─ Team Members ──────────────────────────────────────────────┐│
│  │                                            [+ Invite Member] ││
│  │                                                              ││
│  │  ┌───────────────────────────────────────────────────────┐  ││
│  │  │ Name              │ Email            │ Role   │ Action│  ││
│  │  ├───────────────────────────────────────────────────────┤  ││
│  │  │ John Smith (You)  │ john@acme.com    │ Owner  │       │  ││
│  │  │ Jane Doe          │ jane@acme.com    │ Admin  │ [···] │  ││
│  │  │ Bob Wilson        │ bob@acme.com     │ User   │ [···] │  ││
│  │  └───────────────────────────────────────────────────────┘  ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Pending Invitations ───────────────────────────────────────┐│
│  │                                                              ││
│  │  ┌───────────────────────────────────────────────────────┐  ││
│  │  │ Email             │ Role   │ Sent        │ Action     │  ││
│  │  ├───────────────────────────────────────────────────────┤  ││
│  │  │ new@acme.com      │ User   │ 2 days ago  │ [Resend]   │  ││
│  │  └───────────────────────────────────────────────────────┘  ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### Integrations Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  INTEGRATIONS TAB:                                               │
│                                                                  │
│  ┌─ Warmup Services ───────────────────────────────────────────┐│
│  │                                                              ││
│  │  ┌─ Instantly ─────────────────────────────────────────────┐││
│  │  │                                               ● Connected│││
│  │  │  API Key                                                │││
│  │  │  ┌───────────────────────────────────────────────────┐  │││
│  │  │  │ ••••••••••••••••••••••••••                        │  │││
│  │  │  └───────────────────────────────────────────────────┘  │││
│  │  │                                                         │││
│  │  │  [Test Connection]                      [Disconnect]    │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  │  ┌─ Smartlead ─────────────────────────────────────────────┐││
│  │  │                                           ○ Not Connected│││
│  │  │  API Key                                                │││
│  │  │  ┌───────────────────────────────────────────────────┐  │││
│  │  │  │ Enter your Smartlead API key...                   │  │││
│  │  │  └───────────────────────────────────────────────────┘  │││
│  │  │                                                         │││
│  │  │  [Connect]                                              │││
│  │  └─────────────────────────────────────────────────────────┘││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### API Keys Tab

```
┌─────────────────────────────────────────────────────────────────┐
│  API KEYS TAB:                                                   │
│                                                                  │
│  ┌─ API Keys ──────────────────────────────────────────────────┐│
│  │                                           [+ Create API Key] ││
│  │                                                              ││
│  │  Use API keys to access SMTP INFRA programmatically.        ││
│  │                                                              ││
│  │  ┌───────────────────────────────────────────────────────┐  ││
│  │  │ Name        │ Key           │ Last Used   │ Action    │  ││
│  │  ├───────────────────────────────────────────────────────┤  ││
│  │  │ Production  │ sk_live_8x... │ 2 hours ago │ [Revoke]  │  ││
│  │  │ Development │ sk_test_3k... │ Never       │ [Revoke]  │  ││
│  │  └───────────────────────────────────────────────────────┘  ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### Components List

**Layout:**
- `SettingsPage.tsx` - Main settings page with tabs
- `SettingsTabs.tsx` - Tab navigation component

**General:**
- `WorkspaceSettingsForm.tsx` - Workspace name, timezone
- `SendingDefaultsForm.tsx` - Throttling, schedule defaults

**Team:**
- `TeamMembersList.tsx` - List of workspace members
- `TeamMemberRow.tsx` - Individual member row with actions
- `InviteMemberModal.tsx` - Modal for sending invitations
- `PendingInvitationsList.tsx` - List of pending invites
- `RoleSelector.tsx` - Dropdown for role selection

**Integrations:**
- `IntegrationsList.tsx` - List of available integrations
- `IntegrationCard.tsx` - Individual integration config card
- `ApiKeyInput.tsx` - Masked API key input with reveal toggle

**API Keys:**
- `ApiKeysList.tsx` - List of API keys
- `CreateApiKeyModal.tsx` - Modal for creating new API key
- `ApiKeyDisplay.tsx` - One-time display of full API key

**Shared:**
- `WorkspaceSwitcher.tsx` - Sidebar workspace dropdown

---

## Implementation Order

1. **Database Schema**
   - Create Prisma models for Workspace, User, WorkspaceMember, Integration, ApiKey, Invitation
   - Run migration

2. **Backend API**
   - `routes/workspaces.ts` - Workspace routes
   - `routes/members.ts` - Member management routes
   - `routes/integrations.ts` - Integration routes
   - `routes/api-keys.ts` - API key routes
   - `controllers/` - Request handlers
   - `services/workspace.service.ts` - Business logic
   - `services/invitation.service.ts` - Email invitations
   - `services/encryption.service.ts` - API key encryption
   - `repositories/` - Database queries
   - `middleware/workspace.middleware.ts` - Workspace context injection

3. **Frontend UI**
   - Settings page with tab structure
   - General settings form
   - Team management UI
   - Integrations configuration
   - API keys management
   - Workspace switcher in sidebar

---

## Role Permissions Matrix

| Action | Owner | Admin | User | Viewer |
|--------|-------|-------|------|--------|
| View workspace | ✓ | ✓ | ✓ | ✓ |
| Edit workspace settings | ✓ | ✓ | ✗ | ✗ |
| Delete workspace | ✓ | ✗ | ✗ | ✗ |
| Invite members | ✓ | ✓ | ✗ | ✗ |
| Remove members | ✓ | ✓ | ✗ | ✗ |
| Manage integrations | ✓ | ✓ | ✗ | ✗ |
| Create API keys | ✓ | ✓ | ✓ | ✗ |
| View billing | ✓ | ✓ | ✗ | ✗ |
| Manage campaigns | ✓ | ✓ | ✓ | ✗ |
| View campaigns | ✓ | ✓ | ✓ | ✓ |

---

## Testing Checklist

- [ ] User can create a new workspace
- [ ] User can switch between workspaces
- [ ] User can update workspace settings
- [ ] User can invite team members
- [ ] Invited user receives email and can accept
- [ ] Admin can change member roles
- [ ] Owner can remove members
- [ ] User can add Instantly API key
- [ ] User can add Smartlead API key
- [ ] Integration connection can be tested
- [ ] User can create API key (shown once)
- [ ] User can revoke API key
- [ ] Role permissions are enforced correctly
- [ ] Workspace context persists across navigation
