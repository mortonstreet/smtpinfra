# Dashboard Feature Spec

**Module Owner:** This session
**Status:** Implemented
**Dependencies:** campaigns.md, servers.md (for metrics)
**Sidebar Section:** Sales Center

---

## Implementation Status

### Implemented
- [x] Overview metrics cards (sent, delivered, opened, clicked, replied, bounced)
- [x] Campaign performance summary cards
- [x] Sends over time chart
- [x] Per-campaign breakdown table
- [x] Server/IP health summary
- [x] Warmup status summary
- [x] Date range filtering
- [x] Metric comparison (vs previous period)
- [x] Export functionality (CSV, JSON)
- [x] Dashboard page UI

### Not Implemented
- [ ] Open/click rate trend chart (separate from sends chart)
- [ ] Real-time metric updates (requires WebSocket integration)
- [ ] PDF export format

### Key Files

**Backend:**
- `backend/src/repositories/dashboard.repository.ts` - Database queries
- `backend/src/services/dashboard.service.ts` - Business logic
- `backend/src/api/controllers/dashboard.controller.ts` - Request handlers
- `backend/src/api/routes/dashboard.ts` - API routes

**Frontend:**
- `frontend/app/dashboard/page.tsx` - Main dashboard page
- `frontend/hooks/api/useDashboard.ts` - Data fetching hooks
- `frontend/components/dashboard/metrics/` - Metric card components
- `frontend/components/dashboard/charts/` - Chart components
- `frontend/components/dashboard/tables/` - Table components
- `frontend/components/dashboard/infrastructure/` - Infrastructure health cards
- `frontend/components/dashboard/filters/` - Date range selector

**Shared Types:**
- `shared/types/src/requests/dashboard.ts` - Request/response types

---

## Overview

The Dashboard provides a comprehensive analytics view of email campaign performance and infrastructure health. Users can see key metrics at a glance, track trends over time, compare campaign performance, and monitor server/IP status. This is the primary landing page after login for understanding overall system performance.

---

## User Flow

### Flow 1: Daily Check
1. User logs in, lands on Dashboard
2. Sees overview of today's sending activity
3. Checks open/reply rates
4. Identifies any issues (bounces, IP problems)
5. Clicks through to specific campaigns or servers if needed

### Flow 2: Performance Review
1. User sets date range to last 30 days
2. Reviews overall metrics
3. Compares campaign performance
4. Identifies best-performing campaigns
5. Exports report for team

### Flow 3: Health Monitoring
1. User checks server health section
2. Sees any IPs with issues
3. Reviews warmup progress
4. Takes action on any problems

---

## Data Model

### TypeScript Interfaces

```typescript
// Dashboard Overview Metrics
interface DashboardMetrics {
  period: DateRange;
  previousPeriod?: DateRange;

  sent: MetricValue;
  delivered: MetricValue;
  opened: MetricValue;
  clicked: MetricValue;
  replied: MetricValue;
  bounced: MetricValue;
  unsubscribed: MetricValue;

  deliveryRate: MetricValue;
  openRate: MetricValue;
  clickRate: MetricValue;
  replyRate: MetricValue;
  bounceRate: MetricValue;
}

interface MetricValue {
  current: number;
  previous?: number;
  change?: number;           // percentage change
  changeDirection?: 'up' | 'down' | 'flat';
}

interface DateRange {
  start: Date;
  end: Date;
}

// Time Series Data
interface TimeSeriesPoint {
  date: Date;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
}

// Campaign Summary
interface CampaignSummary {
  id: string;
  name: string;
  status: string;
  sent: number;
  delivered: number;
  openRate: number;
  clickRate: number;
  replyRate: number;
  bounceRate: number;
}

// Infrastructure Health
interface InfrastructureHealth {
  servers: ServerHealthSummary[];
  ips: IpHealthSummary[];
  inboxes: InboxHealthSummary[];
}

interface ServerHealthSummary {
  id: string;
  name: string;
  status: 'healthy' | 'degraded' | 'offline';
  domainCount: number;
  inboxCount: number;
}

interface IpHealthSummary {
  id: string;
  address: string;
  status: 'clean' | 'warning' | 'blacklisted';
  reputationScore: number;
  blacklistCount: number;
}

interface InboxHealthSummary {
  id: string;
  email: string;
  status: 'active' | 'warming' | 'paused';
  warmupProgress?: number;
  sentToday: number;
  dailyLimit: number;
}

// Dashboard Filters
interface DashboardFilter {
  dateRange: DateRange;
  preset?: 'today' | '7d' | '30d' | '90d' | 'custom';
  compareWithPrevious: boolean;
}
```

---

## API Endpoints

### Smartlead Reference

| Smartlead Endpoint | SMTP INFRA Equivalent |
|--------------------|----------------------|
| `GET /api/v1/campaigns/{id}/analytics` | `GET /api/v1/dashboard/campaigns/:id` |
| `GET /api/v1/campaigns/{id}/analytics-by-date` | `GET /api/v1/dashboard/timeline` |

### Dashboard

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/dashboard/overview` | Get overview metrics |
| GET | `/api/v1/dashboard/timeline` | Get time series data |
| GET | `/api/v1/dashboard/campaigns` | Get campaign summaries |
| GET | `/api/v1/dashboard/infrastructure` | Get infra health |
| GET | `/api/v1/dashboard/export` | Export dashboard report |

### Query Parameters

```typescript
// GET /api/v1/dashboard/overview
{
  start: string;              // ISO date
  end: string;                // ISO date
  comparePrevious?: boolean;  // include previous period
}

// GET /api/v1/dashboard/timeline
{
  start: string;
  end: string;
  granularity?: 'hour' | 'day' | 'week';
}
```

---

## UI Components

### Dashboard Page

```
┌─────────────────────────────────────────────────────────────────┐
│  Dashboard                           [Today ▼] [vs Previous ✓]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌────────────┐ │
│  │   12,456    │ │   11,234    │ │    2,891    │ │    456     │ │
│  │    Sent     │ │  Delivered  │ │   Opened    │ │  Clicked   │ │
│  │   ↑ 12%     │ │    ↑ 8%     │ │   ↑ 15%     │ │   ↓ 3%    │ │
│  └─────────────┘ └─────────────┘ └─────────────┘ └────────────┘ │
│                                                                  │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌────────────┐ │
│  │     234     │ │     89      │ │   23.4%     │ │    0.7%    │ │
│  │   Replied   │ │   Bounced   │ │  Open Rate  │ │Bounce Rate │ │
│  │   ↑ 22%     │ │    ↓ 5%     │ │   ↑ 2.1%   │ │   ↓ 0.2%  │ │
│  └─────────────┘ └─────────────┘ └─────────────┘ └────────────┘ │
│                                                                  │
│  ┌─ Sending Activity ──────────────────────────────────────────┐│
│  │                                                              ││
│  │  1000 ┤                                                     ││
│  │   750 ┤          ╭───╮      ╭───╮                          ││
│  │   500 ┤    ╭─────╯   ╰──────╯   ╰─────╮                    ││
│  │   250 ┤────╯                          ╰────                ││
│  │     0 ┼────────────────────────────────────────────────     ││
│  │       Mon    Tue    Wed    Thu    Fri    Sat    Sun        ││
│  │                                                              ││
│  │       ── Sent  ── Opened  ── Replied                        ││
│  │                                                              ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Campaign Performance ─────────────────────────────────────┐ │
│  │                                                              ││
│  │  ┌───────────────────────────────────────────────────────┐  ││
│  │  │ Campaign          │ Sent  │ Opens │ Clicks│ Replies │  ││
│  │  ├───────────────────────────────────────────────────────┤  ││
│  │  │ January Outreach  │ 5,234 │ 24.2% │  5.1% │   2.3%  │  ││
│  │  │ Q1 Prospects      │ 4,891 │ 21.8% │  4.2% │   1.9%  │  ││
│  │  │ Product Launch    │ 2,331 │ 28.5% │  6.8% │   3.1%  │  ││
│  │  └───────────────────────────────────────────────────────┘  ││
│  │                                                     [See All]││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  ┌─ Infrastructure ──────────────┐ ┌─ Warmup Status ───────────┐│
│  │                               │ │                           ││
│  │  Servers: 3 connected         │ │  12 inboxes warming       ││
│  │  IPs: 5 clean, 1 warning      │ │  8 ready (>80%)          ││
│  │  Inboxes: 15 active           │ │  4 in progress           ││
│  │                               │ │                           ││
│  │                     [Details] │ │                 [Details] ││
│  └───────────────────────────────┘ └───────────────────────────┘│
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Metric Card

```
┌─────────────────────────┐
│       12,456            │  ← Value (4xl, bold)
│        Sent             │  ← Label (sm, muted)
│       ↑ 12%             │  ← Change (sm, green/red)
└─────────────────────────┘
```

### Date Range Selector

```
┌─────────────────────────────────────────────────────────────────┐
│  [Today] [7 Days] [30 Days] [90 Days] [Custom...]               │
│                                                                  │
│  ┌─ Custom Range ──────────────────────────────────────────────┐│
│  │                                                              ││
│  │  From: [January 1, 2026    ]  To: [January 15, 2026    ]   ││
│  │                                                              ││
│  │                                    [Cancel] [Apply]         ││
│  └──────────────────────────────────────────────────────────────┘│
│                                                                  │
│  [✓] Compare with previous period                               │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Sending Activity Chart

```
┌─────────────────────────────────────────────────────────────────┐
│  Sending Activity                                [Day ▼]        │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  1000 ┤                                                         │
│       │          ╭───╮      ╭───╮                               │
│   750 ┤          │   │      │   │                               │
│       │    ╭─────╯   ╰──────╯   ╰─────╮                         │
│   500 ┤    │                          │                         │
│       │────╯                          ╰────                     │
│   250 ┤                                                         │
│       │                                                         │
│     0 ┼────────────────────────────────────────────────────     │
│       Mon    Tue    Wed    Thu    Fri    Sat    Sun             │
│                                                                  │
│       ── Sent  ── Opened  ── Clicked  ── Replied               │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Campaign Performance Table

```
┌─────────────────────────────────────────────────────────────────┐
│  Campaign Performance                               [Export]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Campaign          │ Status │ Sent  │ Opens │ Reply │ Bnce │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ January Outreach  │ ● Act  │ 5,234 │ 24.2% │ 2.3%  │ 0.5% │  │
│  │ Q1 Prospects      │ ◐ Pau  │ 4,891 │ 21.8% │ 1.9%  │ 0.8% │  │
│  │ Product Launch    │ ✓ Done │ 2,331 │ 28.5% │ 3.1%  │ 0.3% │  │
│  │ Re-engagement     │ ○ Drft │    0  │  --   │  --   │  --  │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│                    [← Prev]  Page 1 of 2  [Next →]              │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Infrastructure Health Card

```
┌─────────────────────────────────────────────────────────────────┐
│  Infrastructure Health                                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─ Servers ────────────────────────────────────────────────┐   │
│  │  3 Total  │  ● 3 Connected  │  ○ 0 Issues               │   │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  ┌─ IPs ────────────────────────────────────────────────────┐   │
│  │  6 Total  │  ● 5 Clean  │  ⚠ 1 Warning  │  ○ 0 Listed   │   │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│  ┌─ Inboxes ────────────────────────────────────────────────┐   │
│  │  15 Total  │  ● 12 Active  │  ◐ 3 Warming               │   │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│                                          [View Details →]       │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Warmup Status Card

```
┌─────────────────────────────────────────────────────────────────┐
│  Warmup Progress                                                │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ Inbox           │ Day │ Inbox Rate │ Status              │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │ john@acme.com   │ 12  │ 85%        │ ████████░░ Ready    │  │
│  │ sales@acme.com  │ 8   │ 72%        │ ██████░░░░ Good     │  │
│  │ info@acme.io    │ 3   │ 45%        │ ███░░░░░░░ Early    │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
│                                          [View All →]           │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Components List

**Pages:**
- `DashboardPage.tsx` - Main dashboard page

**Metrics:**
- `MetricCardsGrid.tsx` - Grid of metric cards
- `MetricCard.tsx` - Individual metric with change indicator
- `MetricChange.tsx` - Change percentage with arrow

**Charts:**
- `SendingActivityChart.tsx` - Time series line chart
- `ChartLegend.tsx` - Chart legend component
- `ChartTooltip.tsx` - Hover tooltip

**Tables:**
- `CampaignPerformanceTable.tsx` - Campaign metrics table
- `CampaignPerformanceRow.tsx` - Individual campaign row

**Infrastructure:**
- `InfrastructureHealthCard.tsx` - Server/IP summary
- `WarmupStatusCard.tsx` - Warmup progress summary
- `HealthIndicator.tsx` - Status indicator

**Filters:**
- `DateRangeSelector.tsx` - Date range picker
- `DatePresetButtons.tsx` - Quick presets
- `CompareToggle.tsx` - Compare with previous

**Export:**
- `ExportButton.tsx` - Export dropdown
- `ExportModal.tsx` - Export options

---

## Metric Calculation

```typescript
// Calculate dashboard metrics
async function calculateDashboardMetrics(
  workspaceId: string,
  dateRange: DateRange,
  includePrevious: boolean
): Promise<DashboardMetrics> {
  // Get email stats for current period
  const current = await getEmailStats(workspaceId, dateRange);

  // Get previous period if requested
  let previous;
  if (includePrevious) {
    const previousRange = getPreviousPeriod(dateRange);
    previous = await getEmailStats(workspaceId, previousRange);
  }

  // Calculate rates
  const deliveryRate = current.delivered / current.sent * 100;
  const openRate = current.opened / current.delivered * 100;
  const clickRate = current.clicked / current.delivered * 100;
  const replyRate = current.replied / current.delivered * 100;
  const bounceRate = current.bounced / current.sent * 100;

  // Calculate changes
  const calculateChange = (current: number, previous?: number) => {
    if (!previous || previous === 0) return undefined;
    return ((current - previous) / previous) * 100;
  };

  return {
    period: dateRange,
    sent: {
      current: current.sent,
      previous: previous?.sent,
      change: calculateChange(current.sent, previous?.sent),
      changeDirection: getDirection(current.sent, previous?.sent)
    },
    // ... other metrics
  };
}

// Get time series data
async function getTimeSeriesData(
  workspaceId: string,
  dateRange: DateRange,
  granularity: 'hour' | 'day' | 'week'
): Promise<TimeSeriesPoint[]> {
  const emails = await getEmailsByDateRange(workspaceId, dateRange);

  // Group by granularity
  const grouped = groupByPeriod(emails, granularity);

  return grouped.map(group => ({
    date: group.date,
    sent: group.emails.length,
    delivered: group.emails.filter(e => e.status === 'delivered').length,
    opened: group.emails.filter(e => e.openedAt).length,
    clicked: group.emails.filter(e => e.clickedAt).length,
    replied: group.emails.filter(e => e.repliedAt).length,
    bounced: group.emails.filter(e => e.status === 'bounced').length
  }));
}
```

---

## Implementation Order

1. **Database Queries**
   - Aggregate queries for email metrics
   - Time series grouping queries
   - Campaign summary queries
   - Infrastructure health queries

2. **Backend API**
   - `routes/dashboard.ts`
   - `controllers/dashboard.controller.ts`
   - `services/dashboard.service.ts`
   - `services/metrics.service.ts`
   - Caching for expensive queries

3. **Frontend UI**
   - Dashboard page layout
   - Metric cards grid
   - Sending activity chart (Recharts/Tremor)
   - Campaign performance table
   - Infrastructure health cards
   - Date range selector
   - Export functionality

---

## Testing Checklist

- [ ] Overview metrics calculate correctly
- [ ] Previous period comparison works
- [ ] Change percentages are accurate
- [ ] Time series data groups correctly
- [ ] Chart renders with data
- [ ] Campaign table shows correct stats
- [ ] Infrastructure health reflects actual status
- [ ] Warmup progress is accurate
- [ ] Date range filtering works
- [ ] Preset buttons work (Today, 7d, 30d, etc.)
- [ ] Custom date range works
- [ ] Export generates valid CSV
- [ ] Export generates valid PDF (if implemented)
- [ ] Real-time updates work (if implemented)
- [ ] Empty state shows when no data
