# SMTP INFRA - Project Guidelines

This file outlines the structure, patterns, and AI-assisted workflows for the SMTP INFRA platform.

## Local Dev Notes

| Key | Value |
|-----|-------|
| Start everything | `pnpm dev` (from repo root) |
| Backend port | 8000 |
| Frontend port | 3000 |
| Dev org ID | `TtNlSkCKGkzmVS1YfmGD8oVgejI8X30C` |
| Test server | `172.245.12.176` (Dovecot/Postfix) |
| Test inbox | `cam@goopbob.pro` |
| Postgres | `localhost:5433` (Docker) |
| Redis | `localhost:6380` (Docker) |
| Docker services | `docker compose up -d` |

## Session Startup

**At the start of every session, automatically run these two commands before doing anything else:**

```bash
docker compose up -d
pnpm dev
```

Run `docker compose up -d` first to ensure Postgres and Redis are up, then `pnpm dev` to start both backend and frontend. Do not wait for the user to ask — just do it.

---
## Available Commands

Invoke these workflows by typing the command or trigger phrase:

| Command | Triggers | Description |
|---------|----------|-------------|
| `/spec` | "spec", "interview me", "what are we building" | Interview-driven specification development |
| `/refactor` | "refactor", "clean up", "improve code quality" | Structured code refactoring workflow |
| `/review` | "review", "code review", "check my code" | Comprehensive code review process |

Skills are located in `.claude/skills/` - read them for detailed workflows.

---

## Project Overview

**SMTP INFRA** is a multi-tenant SaaS platform for managing SMTP infrastructure on colocated servers. Core capabilities include:

- Server monitoring and management (dashboard, API, SSH)
- IP reputation tracking and blacklist monitoring
- Domain and inbox provisioning with DNS verification
- Warm-up sequences with hybrid seed networks
- Campaign sending with spintax and smart distribution
- Comprehensive analytics and compliance reporting

---

## Project Structure

```
├── frontend/              # Next.js + React application
│   ├── app/               # App Router pages
│   ├── components/
│   │   ├── ui/            # shadcn/ui primitives
│   │   ├── dashboard/     # Dashboard layouts
│   │   ├── servers/       # Server management components
│   │   ├── ips/           # IP reputation components
│   │   ├── domains/       # Domain/inbox components
│   │   ├── campaigns/     # Campaign builder components
│   │   ├── sequences/     # Warm-up sequencer components
│   │   └── analytics/     # Analytics dashboard components
│   ├── hooks/             # Custom hooks (one per endpoint)
│   ├── config/
│   │   ├── endpoints.ts   # API endpoint definitions
│   │   └── queryKeys.ts   # React Query keys
│   └── lib/               # Utilities
│
├── backend/               # Express + Node.js API
│   ├── src/
│   │   ├── routes/        # API route definitions
│   │   ├── controllers/   # Request handlers
│   │   ├── services/      # Business logic
│   │   ├── repositories/  # Database access
│   │   ├── workers/       # Background job processors
│   │   ├── integrations/  # Third-party API clients
│   │   │   ├── blacklist/ # MXToolbox, Spamhaus, etc.
│   │   │   └── dns/       # Cloudflare, Route53
│   │   └── webhooks/      # Webhook handlers
│   └── prisma/            # Database schema & migrations
│
├── shared/                # Shared types & utilities
│   └── types/
│       ├── entities/      # Core entity types
│       ├── requests/      # API request types
│       └── responses/     # API response types
│
├── specs/                 # Feature specifications
│   ├── create-spec.md     # Workflow for creating specs
│   └── update-spec.md     # Workflow for updating specs
│
├── CLAUDE.md              # This file
├── SPEC.md                # Product specification
└── FRONTEND_SPEC.md       # Frontend design specification
```

---

## Full Stack Development Pattern

Always split full stack requests into sequential tasks:

### 1. Database Layer
- Create schemas in `backend/prisma/schema.prisma`
- Run migrations with `pnpm prisma migrate dev`
- Seed data if needed in `backend/prisma/seed.ts`

### 2. Shared Types
- Create entity types in `shared/types/entities/`
- Create request/response types in `shared/types/requests/` and `shared/types/responses/`
- Always derive from Prisma types - never duplicate

### 3. Backend Route
- Follow: `route → controller → service → repository` pattern
- See Backend Patterns below

### 4. Frontend Components
- Break into reusable components
- See Frontend Patterns below

---

## Backend Patterns

### Architecture Flow
```
Route → Controller → Service → Repository/Integration/Worker
```

### Rules

**Controllers**
- No business logic - only destructure requests and call services
- Type using handler types with `validate` and `merge` utility
- Example:
  ```typescript
  export const getServer: Handler<GetServerRequest, GetServerResponse> = async (req) => {
    const { serverId } = validate(req.params, GetServerParamsSchema);
    return serverService.getById(serverId);
  };
  ```

**Services**
- Keep functions short and focused
- Break complex operations into multiple functions
- Handle business logic and orchestration
- Never make direct database calls
- Coordinate between repositories and integrations

**Repositories**
- All database calls live here - nowhere else
- Use `withIdAndTimestamp` utility on all creates
- Example:
  ```typescript
  export const create = async (data: CreateServerInput): Promise<Server> => {
    return db.server.create({ data: withIdAndTimestamp(data) });
  };
  ```

**Integrations**
- Third-party API clients (blacklist APIs, DNS providers)
- Implement retry logic and error handling
- Cache responses where appropriate

**Workers**
- Background job processors for async tasks
- Campaign sending, warm-up sequences, blacklist checks
- Use Redis/BullMQ for job queuing

---

## SMTP-Specific Services

### Server Management
- `serverService` - CRUD and health monitoring
- `serverHealthWorker` - Periodic health checks
- Server metrics: CPU, memory, disk, queue depth

### IP Reputation
- `ipReputationService` - Reputation tracking and scoring
- `blacklistIntegration` - MXToolbox, Spamhaus, Barracuda APIs
- `blacklistCheckWorker` - Scheduled blacklist monitoring
- Store IP history for acquired/used IPs

### Domain & Inbox
- `domainService` - Domain CRUD and DNS verification
- `inboxService` - Mailbox provisioning
- `dnsVerificationService` - SPF, DKIM, DMARC checks
- `webhookForwardingService` - Incoming mail handling

### Warm-up Sequencer
- `sequenceService` - Sequence management
- `seedNetworkService` - Seed list coordination
- `warmupWorker` - Automated warm-up execution
- Track engagement from seed network

### Campaign Sending
- `campaignService` - Campaign CRUD and orchestration
- `templateService` - Template and spintax handling
- `sendingWorker` - Email dispatch with throttling
- `distributionService` - Smart IP selection and rotation

### Analytics
- `analyticsService` - Aggregated metrics
- `eventTrackingService` - Opens, clicks, bounces
- `reportingService` - Dashboard data

---

## Frontend Patterns

### Component Architecture
- Break everything into small, reusable components
- Use shadcn/ui components with the light professional theme
- Prefer Server Components for performance
- Use Client Components only when needed (interactivity, hooks)

### Data Fetching
- Add new endpoints to `config/endpoints.ts`
- Add query keys to `config/queryKeys.ts`
- Create a custom hook for each endpoint:
  ```typescript
  // hooks/useServers.ts
  export const useServers = () => {
    return useQuery({
      queryKey: queryKeys.servers.all,
      queryFn: () => api.get(endpoints.servers.list),
    });
  };
  ```

### Real-time Updates
- Use WebSocket or polling for live server status
- Optimistic UI updates for user actions
- React Query for server state, Zustand for client state

### File Organization
```
frontend/
├── app/                   # Next.js app router pages
│   ├── dashboard/         # Main dashboard routes
│   │   ├── servers/       # Server management
│   │   ├── ips/           # IP reputation
│   │   ├── domains/       # Domain/inbox management
│   │   ├── campaigns/     # Campaign management
│   │   ├── sequences/     # Warm-up sequences
│   │   ├── analytics/     # Analytics dashboards
│   │   └── settings/      # Organization settings
│   └── auth/              # Authentication pages
├── components/
│   ├── ui/                # shadcn/ui primitives
│   └── features/          # Feature-specific components
├── hooks/                 # Custom hooks (one per endpoint)
├── config/
│   ├── endpoints.ts       # API endpoint definitions
│   └── queryKeys.ts       # React Query keys
└── lib/                   # Utilities
```

---

## API-First Design

### OpenAPI Specification
- Document all endpoints in OpenAPI 3.0 format
- Generate TypeScript types from OpenAPI spec
- Maintain versioned API (`/api/v1/`)

### Rate Limiting
- Implement rate limits per tenant
- Separate limits for different endpoint categories
- Return `429 Too Many Requests` with retry-after header

### Error Handling
- Consistent error response format:
  ```typescript
  {
    error: {
      code: "VALIDATION_ERROR",
      message: "Human readable message",
      details: { field: "email", issue: "invalid format" }
    }
  }
  ```
- Use appropriate HTTP status codes

### Authentication
- Enterprise SSO (SAML/OIDC) for authentication
- JWT tokens for API access
- Tenant-scoped permissions

---

## Database Patterns

### Schema Rules
- All IDs are UUIDs
- Timestamps on all tables (`createdAt`, `updatedAt`)
- Soft deletes for audit trail (`deletedAt`)
- Tenant isolation on all queries

### Indexing Strategy
- Index on `tenantId` for all tenant-scoped tables
- Index on foreign keys
- Index on frequently filtered columns
- Composite indexes for common query patterns

### Migrations
- Always use Prisma migrations
- Never edit production database directly
- Include rollback strategy in migration notes

---

## Background Jobs

### Queue Workers
- Use BullMQ with Redis for job queuing
- Implement retry with exponential backoff
- Dead letter queue for failed jobs

### Job Types
| Job | Queue | Description |
|-----|-------|-------------|
| `campaign.send` | `sending` | Send campaign emails with throttling |
| `warmup.execute` | `warmup` | Execute warm-up sequence steps |
| `blacklist.check` | `monitoring` | Check IP blacklist status |
| `server.health` | `monitoring` | Collect server health metrics |
| `dns.verify` | `verification` | Verify domain DNS records |

---

## Dependency Management

**Never edit package.json directly.**

Always use the package manager:
```bash
# Install a dependency
pnpm add <package>

# Install a dev dependency
pnpm add -D <package>

# Install in a specific workspace
pnpm add <package> --filter frontend
pnpm add <package> --filter backend
pnpm add <package> --filter shared
```

---

## Environment Variables

### Required Variables
```env
# Database
DATABASE_URL=postgresql://...

# Redis
REDIS_URL=redis://...

# Auth
SSO_ISSUER=https://...
SSO_CLIENT_ID=...
SSO_CLIENT_SECRET=...

# Integrations
MXTOOLBOX_API_KEY=...
CLOUDFLARE_API_TOKEN=...

# App
APP_URL=https://...
API_URL=https://...
```

### Local Development
- Copy `.env.example` to `.env`
- Use Docker Compose for Postgres and Redis
- Never commit `.env` files — and never commit editor swapfiles of them either;
  a vim `.env.swp` contains the file's full text, secrets included

### Layered env: never overwrite real credentials to test locally
`backend/src/lib/load-env.ts` loads `backend/.env.mock` **before** `backend/.env`.
dotenv does not overwrite an already-set key, so `.env.mock` wins and `.env`
fills in the rest.

```bash
cp backend/.env.mock.example backend/.env.mock   # point at local mocks
rm backend/.env.mock                             # back to live
```

`.env` therefore always holds the real values, and switching to a mock is
creating or deleting a file rather than editing credentials in place. Set
`ENV_FILE` to use a different override file.

The default direction is deliberate: a stray `.env.mock` sends you to a mock,
where nothing can be purchased. The failure mode worth engineering against is
silently transacting against a live provider account.

---

## Testing

### Backend Tests
- Unit tests for services and utilities
- Integration tests for API endpoints
- Use test database for integration tests

### Frontend Tests
- Component tests with React Testing Library
- E2E tests with Playwright for critical flows

### Running Tests
```bash
# Backend tests
pnpm --filter backend test

# Frontend tests
pnpm --filter frontend test

# E2E tests
pnpm test:e2e
```

---

## Quick Reference

| Task | Location | Pattern |
|------|----------|---------|
| New API endpoint | `backend/src/routes/` | route → controller → service → repository |
| New DB query | `backend/src/repositories/` | Use `withIdAndTimestamp` on creates |
| New shared type | `shared/types/` | Derive from Prisma types |
| New component | `frontend/components/` | Server Component default |
| New data hook | `frontend/hooks/` | One hook per endpoint |
| New endpoint config | `frontend/config/` | Add to endpoints.ts + queryKeys.ts |
| New background job | `backend/src/workers/` | BullMQ worker with retry logic |
| New integration | `backend/src/integrations/` | Client with retry and caching |

---

## Compliance Requirements

### GDPR
- Data export on request
- Right to deletion
- Consent tracking
- Data processing records

### SOC 2
- Audit logging for all actions
- Access control enforcement
- Encryption at rest and in transit
- Regular access reviews

### Data Retention
- Configurable retention policies per tenant
- Automated cleanup jobs
- Archive before deletion

---

*Last updated: January 2026*
