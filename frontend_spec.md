# SMTP INFRA - Frontend Design Specification

## Overview

A light, professional SaaS interface for SMTP infrastructure management. Clean, functional design prioritizing clarity, efficiency, and data visualization. Inspired by modern SaaS applications like Linear, Vercel, and Mailchimp.

---

## 1. Aesthetic Direction

### Core Principles
- **Clean & Professional** - Business-appropriate appearance
- **Light Theme** - White backgrounds with subtle depth
- **Data-First** - Clear presentation of metrics and status
- **Functional** - Every element serves a purpose
- **Responsive** - Full functionality across all devices
- **Accessible** - WCAG 2.1 AA compliance

### Visual Style Keywords
- Modern SaaS
- Clean and minimal
- Professional and trustworthy
- Data-driven
- Efficient workspace

---

## 2. Color Palette

### Base Colors
```css
/* Backgrounds */
--background:           #ffffff;   /* Primary background */
--background-secondary: #f9fafb;   /* Cards, sidebars */
--background-tertiary:  #f3f4f6;   /* Hover states, alternating rows */

/* Text */
--foreground:           #111827;   /* Primary text */
--foreground-secondary: #374151;   /* Secondary text */
--foreground-muted:     #6b7280;   /* Muted text, placeholders */
--foreground-subtle:    #9ca3af;   /* Hints, disabled */

/* Borders */
--border:               #e5e7eb;   /* Default borders */
--border-focus:         #d1d5db;   /* Focus state borders */
--border-strong:        #9ca3af;   /* Emphasized borders */
```

### Accent Colors
```css
/* Primary (Blue) */
--primary:              #3b82f6;   /* Primary actions, links */
--primary-hover:        #2563eb;   /* Primary hover */
--primary-light:        #eff6ff;   /* Primary backgrounds */

/* Secondary (Gray) */
--secondary:            #6b7280;   /* Secondary actions */
--secondary-hover:      #4b5563;   /* Secondary hover */
```

### Status Colors
```css
/* Success */
--success:              #10b981;   /* Green - healthy, clean, delivered */
--success-light:        #ecfdf5;   /* Success backgrounds */
--success-border:       #6ee7b7;   /* Success borders */

/* Warning */
--warning:              #f59e0b;   /* Amber - degraded, warming */
--warning-light:        #fffbeb;   /* Warning backgrounds */
--warning-border:       #fcd34d;   /* Warning borders */

/* Error */
--error:                #ef4444;   /* Red - critical, listed, failed */
--error-light:          #fef2f2;   /* Error backgrounds */
--error-border:         #fca5a5;   /* Error borders */

/* Info */
--info:                 #3b82f6;   /* Blue - info, running */
--info-light:           #eff6ff;   /* Info backgrounds */
--info-border:          #93c5fd;   /* Info borders */

/* Neutral */
--neutral:              #6b7280;   /* Gray - offline, paused */
--neutral-light:        #f9fafb;   /* Neutral backgrounds */
--neutral-border:       #d1d5db;   /* Neutral borders */
```

### Status Mapping
| Status | Color | Use Case |
|--------|-------|----------|
| Healthy / Clean | Success Green | Server healthy, IP clean |
| Running / Sending | Info Blue | Sequence running, campaign sending |
| Warning / Degraded | Warning Amber | Server degraded, warming IP |
| Error / Listed | Error Red | Server critical, IP blacklisted |
| Offline / Paused | Neutral Gray | Server offline, sending paused |

---

## 3. Typography

### Font Stack
```css
/* Primary (UI) */
--font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI',
             Roboto, 'Helvetica Neue', Arial, sans-serif;

/* Monospace (Data) */
--font-mono: 'JetBrains Mono', 'Fira Code', 'SF Mono', Monaco,
             'Cascadia Code', Consolas, monospace;
```

### Type Scale
```css
--text-xs:    0.75rem;    /* 12px - labels, badges */
--text-sm:    0.875rem;   /* 14px - body small, table cells */
--text-base:  1rem;       /* 16px - body default */
--text-lg:    1.125rem;   /* 18px - large body */
--text-xl:    1.25rem;    /* 20px - section headers */
--text-2xl:   1.5rem;     /* 24px - page headers */
--text-3xl:   1.875rem;   /* 30px - hero headers */
--text-4xl:   2.25rem;    /* 36px - dashboard metrics */
```

### Font Weights
```css
--font-normal:    400;    /* Body text */
--font-medium:    500;    /* Labels, emphasis */
--font-semibold:  600;    /* Headers, buttons */
--font-bold:      700;    /* Strong emphasis */
```

### Usage Guidelines
| Element | Font | Size | Weight |
|---------|------|------|--------|
| Page Title | Inter | 2xl | semibold |
| Section Header | Inter | xl | semibold |
| Card Title | Inter | base | semibold |
| Body Text | Inter | sm-base | normal |
| Labels | Inter | xs-sm | medium |
| Button Text | Inter | sm | semibold |
| Table Header | Inter | xs | medium (uppercase) |
| Table Cell | Inter | sm | normal |
| Metric Value | Inter | 4xl | bold |
| Metric Label | Inter | sm | medium |
| IP Address | JetBrains Mono | sm | normal |
| Code/Logs | JetBrains Mono | sm | normal |

---

## 4. Spacing System

### Base Scale
```css
--space-0:    0;          /* 0px */
--space-1:    0.25rem;    /* 4px */
--space-2:    0.5rem;     /* 8px */
--space-3:    0.75rem;    /* 12px */
--space-4:    1rem;       /* 16px */
--space-5:    1.25rem;    /* 20px */
--space-6:    1.5rem;     /* 24px */
--space-8:    2rem;       /* 32px */
--space-10:   2.5rem;     /* 40px */
--space-12:   3rem;       /* 48px */
--space-16:   4rem;       /* 64px */
--space-20:   5rem;       /* 80px */
```

### Usage
| Context | Spacing |
|---------|---------|
| Inline spacing | 4-8px |
| Component padding | 12-16px |
| Card padding | 16-24px |
| Section padding | 24-32px |
| Page padding | 24-48px |
| Between sections | 32-64px |

---

## 5. Border & Shadow

### Border Radius
```css
--radius-none:  0;        /* Sharp corners */
--radius-sm:    0.25rem;  /* 4px - badges, tags */
--radius-md:    0.375rem; /* 6px - buttons, inputs */
--radius-lg:    0.5rem;   /* 8px - cards */
--radius-xl:    0.75rem;  /* 12px - modals */
--radius-2xl:   1rem;     /* 16px - large cards */
--radius-full:  9999px;   /* Pills, avatars */
```

### Box Shadows
```css
/* Subtle elevation */
--shadow-sm:    0 1px 2px 0 rgb(0 0 0 / 0.05);
--shadow:       0 1px 3px 0 rgb(0 0 0 / 0.1),
                0 1px 2px -1px rgb(0 0 0 / 0.1);
--shadow-md:    0 4px 6px -1px rgb(0 0 0 / 0.1),
                0 2px 4px -2px rgb(0 0 0 / 0.1);
--shadow-lg:    0 10px 15px -3px rgb(0 0 0 / 0.1),
                0 4px 6px -4px rgb(0 0 0 / 0.1);

/* Focus rings */
--ring-primary: 0 0 0 2px var(--background),
                0 0 0 4px var(--primary);
--ring-error:   0 0 0 2px var(--background),
                0 0 0 4px var(--error);
```

### Shadow Usage
| Element | Shadow |
|---------|--------|
| Cards (default) | none or shadow-sm |
| Cards (hover) | shadow |
| Dropdowns | shadow-md |
| Modals | shadow-lg |
| Tooltips | shadow-md |

---

## 6. Layout Structure

### App Shell
```
┌─────────────────────────────────────────────────────────────────┐
│  ┌────────┐                                                     │
│  │        │                                                     │
│  │  Side  │              Main Content Area                      │
│  │  bar   │                                                     │
│  │        │                                                     │
│  │  240px │              flex-1                                 │
│  │        │                                                     │
│  │        │                                                     │
│  └────────┘                                                     │
└─────────────────────────────────────────────────────────────────┘
```

### Sidebar
- Width: 240px (expanded), 64px (collapsed)
- Background: --background-secondary
- Border: 1px solid --border on right edge
- Fixed position, full height

### Main Content
- Max width: 1440px (centered)
- Padding: 24px (desktop), 16px (mobile)
- Background: --background

### Page Header
- Height: ~60px
- Contains: Breadcrumb, Page title, Primary action button
- Sticky top: 0
- Background: --background with subtle shadow on scroll

---

## 7. Component Specifications

### Navigation Sidebar

```
┌────────────────────┐
│  SMTP INFRA        │  Logo/Brand
├────────────────────┤
│  ○ Dashboard       │
│  ○ Servers         │
│  ○ IPs             │
│  ○ Domains         │
│  ○ Sequences       │
│  ○ Campaigns       │
│  ○ Analytics       │
├────────────────────┤
│  ○ Settings        │
│                    │
│  ┌──────────────┐  │
│  │ User Avatar  │  │  User Menu
│  │ user@acme.io │  │
│  └──────────────┘  │
└────────────────────┘
```

**Nav Item States:**
```css
/* Default */
color: var(--foreground-secondary);
background: transparent;

/* Hover */
color: var(--foreground);
background: var(--background-tertiary);

/* Active */
color: var(--primary);
background: var(--primary-light);
font-weight: 500;
```

### Cards

**Standard Card:**
```css
background: var(--background);
border: 1px solid var(--border);
border-radius: var(--radius-lg);
padding: var(--space-4) var(--space-5);
```

**Metric Card:**
```
┌─────────────────────┐
│  Emails Sent        │  Label (muted)
│  12,456             │  Value (4xl, bold)
│  ↑ 12% from last wk │  Trend (sm, success/error)
└─────────────────────┘
```

**Status Card (Server/IP):**
```
┌─────────────────────────────┐
│  mail-01.example.com  ● ←── Status indicator
│                             │
│  CPU  ████████░░  78%       │  Progress bars
│  RAM  ██████░░░░  58%       │
│  Disk ████░░░░░░  42%       │
│  Queue: 1,234               │
│                             │
│  [SSH]  [Details]           │  Action buttons
└─────────────────────────────┘
```

### Buttons

**Primary Button:**
```css
background: var(--primary);
color: white;
border-radius: var(--radius-md);
padding: 10px 16px;
font-weight: 600;
font-size: 14px;
box-shadow: var(--shadow-sm);

/* Hover */
background: var(--primary-hover);

/* Disabled */
opacity: 0.5;
cursor: not-allowed;
```

**Secondary Button:**
```css
background: var(--background);
color: var(--foreground);
border: 1px solid var(--border);
border-radius: var(--radius-md);
padding: 10px 16px;

/* Hover */
background: var(--background-secondary);
border-color: var(--border-focus);
```

**Ghost Button:**
```css
background: transparent;
color: var(--foreground-secondary);
padding: 10px 16px;

/* Hover */
background: var(--background-tertiary);
color: var(--foreground);
```

**Destructive Button:**
```css
background: var(--error);
color: white;

/* Hover */
background: #dc2626;
```

**Button Sizes:**
| Size | Padding | Font Size | Height |
|------|---------|-----------|--------|
| sm | 6px 12px | 13px | 32px |
| md | 10px 16px | 14px | 40px |
| lg | 12px 20px | 16px | 48px |

### Form Inputs

**Text Input:**
```css
background: var(--background);
border: 1px solid var(--border);
border-radius: var(--radius-md);
padding: 10px 12px;
font-size: 14px;
height: 40px;

/* Placeholder */
color: var(--foreground-subtle);

/* Focus */
border-color: var(--primary);
box-shadow: var(--ring-primary);
outline: none;

/* Error */
border-color: var(--error);
box-shadow: var(--ring-error);

/* Disabled */
background: var(--background-secondary);
color: var(--foreground-muted);
cursor: not-allowed;
```

**Label:**
```css
font-size: 14px;
font-weight: 500;
color: var(--foreground);
margin-bottom: 6px;
```

**Helper Text:**
```css
font-size: 13px;
color: var(--foreground-muted);
margin-top: 6px;
```

**Error Text:**
```css
font-size: 13px;
color: var(--error);
margin-top: 6px;
```

### Tables

```
┌─────────────────────────────────────────────────────────────────┐
│  NAME          │ STATUS    │ REPUTATION │ SERVER    │ ACTIONS  │
├─────────────────────────────────────────────────────────────────┤
│  192.168.1.10  │ ● Clean   │ 95/100     │ mail-01   │  [···]   │
│  192.168.1.11  │ ○ Listed  │ 45/100     │ mail-01   │  [···]   │
│  192.168.1.12  │ ● Clean   │ 88/100     │ mail-02   │  [···]   │
└─────────────────────────────────────────────────────────────────┘
```

**Table Styles:**
```css
/* Header */
background: var(--background-secondary);
font-size: 12px;
font-weight: 500;
text-transform: uppercase;
letter-spacing: 0.05em;
color: var(--foreground-muted);
padding: 12px 16px;
border-bottom: 1px solid var(--border);

/* Row */
padding: 16px;
border-bottom: 1px solid var(--border);

/* Row Hover */
background: var(--background-tertiary);

/* Cell */
font-size: 14px;
color: var(--foreground);
```

### Badges & Tags

**Status Badge:**
```css
display: inline-flex;
align-items: center;
gap: 6px;
padding: 4px 10px;
border-radius: var(--radius-full);
font-size: 12px;
font-weight: 500;

/* Variants */
.success {
  background: var(--success-light);
  color: var(--success);
}
.warning {
  background: var(--warning-light);
  color: var(--warning);
}
.error {
  background: var(--error-light);
  color: var(--error);
}
.info {
  background: var(--info-light);
  color: var(--info);
}
.neutral {
  background: var(--neutral-light);
  color: var(--neutral);
}
```

**Status Dot:**
```css
width: 8px;
height: 8px;
border-radius: var(--radius-full);

.success { background: var(--success); }
.warning { background: var(--warning); }
.error { background: var(--error); }
.info { background: var(--info); }
.neutral { background: var(--neutral); }
```

### Modals

```
┌─────────────────────────────────────────────────────────────────┐
│                                                          [×]    │
│                                                                 │
│  Modal Title                                                    │
│                                                                 │
│  ─────────────────────────────────────────────────────────────  │
│                                                                 │
│  Modal content goes here. Can include forms, text,             │
│  or other components.                                           │
│                                                                 │
│                                                                 │
│                                                                 │
│  ─────────────────────────────────────────────────────────────  │
│                                                                 │
│                              [Cancel]  [Confirm Action]         │
└─────────────────────────────────────────────────────────────────┘
```

**Modal Styles:**
```css
/* Overlay */
background: rgba(0, 0, 0, 0.5);
backdrop-filter: blur(4px);

/* Container */
background: var(--background);
border-radius: var(--radius-xl);
box-shadow: var(--shadow-lg);
max-width: 560px;
width: 100%;
padding: 0;

/* Header */
padding: 20px 24px;
border-bottom: 1px solid var(--border);

/* Body */
padding: 24px;

/* Footer */
padding: 16px 24px;
border-top: 1px solid var(--border);
display: flex;
justify-content: flex-end;
gap: 12px;
```

### Tooltips

```css
background: var(--foreground);
color: var(--background);
padding: 8px 12px;
border-radius: var(--radius-md);
font-size: 13px;
box-shadow: var(--shadow-md);
max-width: 250px;
```

### Dropdowns

```css
/* Container */
background: var(--background);
border: 1px solid var(--border);
border-radius: var(--radius-lg);
box-shadow: var(--shadow-md);
padding: 4px;
min-width: 180px;

/* Item */
padding: 8px 12px;
border-radius: var(--radius-sm);
font-size: 14px;
cursor: pointer;

/* Item Hover */
background: var(--background-tertiary);

/* Item Active */
background: var(--primary-light);
color: var(--primary);

/* Separator */
height: 1px;
background: var(--border);
margin: 4px 0;
```

---

## 8. Data Visualization

### Progress Bars

```css
/* Track */
height: 8px;
background: var(--background-tertiary);
border-radius: var(--radius-full);
overflow: hidden;

/* Fill */
height: 100%;
border-radius: var(--radius-full);
transition: width 300ms ease;

/* Variants */
.default { background: var(--primary); }
.success { background: var(--success); }
.warning { background: var(--warning); }
.error { background: var(--error); }
```

### Charts (Recharts/Tremor)

**Color Palette for Charts:**
```javascript
const chartColors = {
  primary: '#3b82f6',
  secondary: '#6b7280',
  success: '#10b981',
  warning: '#f59e0b',
  error: '#ef4444',
  series: [
    '#3b82f6', // Blue
    '#10b981', // Green
    '#f59e0b', // Amber
    '#8b5cf6', // Purple
    '#ec4899', // Pink
    '#06b6d4', // Cyan
  ]
};
```

**Chart Container:**
```css
background: var(--background);
border: 1px solid var(--border);
border-radius: var(--radius-lg);
padding: 20px;
```

### Metric Display

```
┌────────────────────────────────────────────┐
│                                            │
│          12,456                            │  Value
│         Emails Sent                        │  Label
│                                            │
│    ↑ 12.3% from last week                  │  Trend
│                                            │
└────────────────────────────────────────────┘
```

**Trend Indicator:**
```css
.positive {
  color: var(--success);
}
.positive::before {
  content: '↑';
  margin-right: 4px;
}

.negative {
  color: var(--error);
}
.negative::before {
  content: '↓';
  margin-right: 4px;
}

.neutral {
  color: var(--foreground-muted);
}
```

---

## 9. Page Layouts

### Dashboard Home

```
┌─────────────────────────────────────────────────────────────────┐
│  Dashboard                              [Time Range: This Week] │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐           │
│  │ 12,456  │  │  89.2%  │  │  23.4%  │  │  0.12%  │           │
│  │ Sent    │  │ Deliver │  │ Opens   │  │ Bounce  │           │
│  └─────────┘  └─────────┘  └─────────┘  └─────────┘           │
│                                                                 │
│  ┌─ Sending Activity ─────────────────────────────────────────┐│
│  │                                                             ││
│  │     [Chart: Line graph of sends over time]                 ││
│  │                                                             ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  ┌─ Server Health ─────────┐  ┌─ IP Status ───────────────────┐│
│  │ mail-01  ● Healthy      │  │ 4/5 IPs Clean                 ││
│  │ mail-02  ○ Degraded     │  │ 1 IP Listed                   ││
│  │ mail-03  ● Healthy      │  │                               ││
│  └─────────────────────────┘  └───────────────────────────────┘│
│                                                                 │
│  ┌─ Recent Activity ──────────────────────────────────────────┐│
│  │ Campaign "January Outreach" completed - 23.4% open rate    ││
│  │ IP 192.168.1.11 listed on Spamhaus                        ││
│  │ Sequence "Q1 Warm-up" reached day 15                       ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### List Page (Servers, IPs, Domains, etc.)

```
┌─────────────────────────────────────────────────────────────────┐
│  Servers                                        [+ Add Server]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  [Search...                ] [Status ▼] [Sort: Name ▼]         │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ HOSTNAME        │ IP ADDRESS   │ STATUS   │ QUEUE │ ACTION ││
│  ├─────────────────────────────────────────────────────────────┤│
│  │ mail-01.ex...   │ 192.168.1.1  │ ● Health │ 1,234 │  [···] ││
│  │ mail-02.ex...   │ 192.168.1.2  │ ○ Degrad │ 8,921 │  [···] ││
│  │ mail-03.ex...   │ 192.168.1.3  │ ● Health │   456 │  [···] ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│                      [← Prev] Page 1 of 3 [Next →]             │
└─────────────────────────────────────────────────────────────────┘
```

### Detail Page (Server Detail, IP Detail, etc.)

```
┌─────────────────────────────────────────────────────────────────┐
│  ← Back to Servers                                              │
│                                                                 │
│  mail-01.example.com                    ● Healthy               │
│  192.168.1.1                                                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  [Overview] [Metrics] [Logs] [Settings]        ← Tabs          │
│                                                                 │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐           │
│  │   67%   │  │   45%   │  │   32%   │  │  1,234  │           │
│  │   CPU   │  │   RAM   │  │  Disk   │  │  Queue  │           │
│  └─────────┘  └─────────┘  └─────────┘  └─────────┘           │
│                                                                 │
│  ┌─ Resource Usage (24h) ─────────────────────────────────────┐│
│  │                                                             ││
│  │     [Chart: Area graph of resource usage]                  ││
│  │                                                             ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  ┌─ Associated IPs ───────────────────────────────────────────┐│
│  │ 192.168.1.10  ● Clean   95/100                             ││
│  │ 192.168.1.11  ○ Listed  45/100                             ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  [Open SSH Console]                          [Edit] [Delete]   │
└─────────────────────────────────────────────────────────────────┘
```

### Form Page (Campaign Builder)

```
┌─────────────────────────────────────────────────────────────────┐
│  New Campaign                              [Save Draft] [Send]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  Campaign Name                                                  │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ January Outreach                                            ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  From Address                     Reply-To (optional)           │
│  ┌───────────────────────┐       ┌───────────────────────────┐ │
│  │ sales@example.com   ▼│       │ replies@example.com       │ │
│  └───────────────────────┘       └───────────────────────────┘ │
│                                                                 │
│  Subject Line                                                   │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ {Quick question|Reaching out} about {{company}}             ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  Email Body                                                     │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ {Hi|Hello|Hey} {{first_name}},                              ││
│  │                                                              ││
│  │ {I wanted to reach out|I'm reaching out} about your...      ││
│  │                                                              ││
│  │ {Best|Thanks|Cheers},                                        ││
│  │ {{sender_name}}                                              ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  Preview                                    [↻ Refresh]         │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Hi John,                                                    ││
│  │                                                              ││
│  │ I wanted to reach out about your company Acme Corp...       ││
│  │                                                              ││
│  │ Best,                                                        ││
│  │ Sarah                                                        ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  ┌─ Contact List ─────────────────────────────────────────────┐│
│  │  [Upload CSV] or [Select existing list ▼]                   ││
│  │  5,000 contacts loaded                                      ││
│  └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│  ┌─ Send Settings ────────────────────────────────────────────┐│
│  │  Distribution: ○ Single IP  ● Smart Distribution            ││
│  │  Throttle: [50] per IP/hour  Daily max: [5000]              ││
│  │  Schedule: [Jan 20, 2026] [09:00] - [17:00] [PST]           ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

---

## 10. Loading & Empty States

### Skeleton Loading

```css
/* Skeleton base */
background: linear-gradient(
  90deg,
  var(--background-tertiary) 25%,
  var(--background-secondary) 50%,
  var(--background-tertiary) 75%
);
background-size: 200% 100%;
animation: skeleton-pulse 1.5s ease-in-out infinite;
border-radius: var(--radius-md);

@keyframes skeleton-pulse {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
```

**Skeleton Examples:**
```
Card Skeleton:
┌─────────────────────────────────────┐
│  ████████████████                   │  ← Title
│  ████████                           │  ← Subtitle
│                                     │
│  ████████████████████████████████   │  ← Content
│  ████████████████████████           │
└─────────────────────────────────────┘

Table Skeleton:
┌─────────────────────────────────────────────────────────────────┐
│  ████████  │  ████████  │  ██████  │  ████████  │  ████         │
│  ████████  │  ████████  │  ██████  │  ████████  │  ████         │
│  ████████  │  ████████  │  ██████  │  ████████  │  ████         │
└─────────────────────────────────────────────────────────────────┘
```

### Empty States

```
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│                         ┌─────────┐                            │
│                         │   📭    │                            │
│                         └─────────┘                            │
│                                                                 │
│                      No servers yet                            │
│                                                                 │
│            Add your first server to start monitoring           │
│            your SMTP infrastructure.                           │
│                                                                 │
│                      [+ Add Server]                            │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

**Empty State Styles:**
```css
text-align: center;
padding: 64px 24px;

.icon {
  font-size: 48px;
  margin-bottom: 16px;
}

.title {
  font-size: 18px;
  font-weight: 600;
  color: var(--foreground);
  margin-bottom: 8px;
}

.description {
  font-size: 14px;
  color: var(--foreground-muted);
  margin-bottom: 24px;
  max-width: 320px;
  margin-left: auto;
  margin-right: auto;
}
```

---

## 11. Responsive Breakpoints

### Breakpoints
```css
--screen-sm:   640px;    /* Mobile landscape */
--screen-md:   768px;    /* Tablet portrait */
--screen-lg:   1024px;   /* Tablet landscape / Small desktop */
--screen-xl:   1280px;   /* Desktop */
--screen-2xl:  1536px;   /* Large desktop */
```

### Mobile Adaptations

**Navigation:**
- Sidebar collapses to bottom tab bar
- 5 primary nav items visible
- "More" menu for additional items

**Tables:**
- Convert to card list format
- Stack columns vertically
- Priority information visible first

**Cards:**
- Full width (single column)
- Reduced padding (16px)

**Forms:**
- Full width inputs
- Stacked layout
- Larger touch targets (48px min)

**Modals:**
- Full screen on mobile
- Slide up from bottom
- Fixed header and footer

---

## 12. Accessibility

### Color Contrast
All text meets WCAG 2.1 AA standards:
- Normal text: 4.5:1 minimum
- Large text: 3:1 minimum
- UI components: 3:1 minimum

### Focus States
```css
/* Visible focus ring */
*:focus-visible {
  outline: none;
  box-shadow: var(--ring-primary);
}

/* Skip focus ring for mouse users */
*:focus:not(:focus-visible) {
  outline: none;
  box-shadow: none;
}
```

### Keyboard Navigation
- All interactive elements focusable
- Logical tab order
- Escape closes modals/dropdowns
- Arrow keys navigate dropdowns
- Enter/Space activates buttons

### Screen Reader Support
- Semantic HTML elements
- ARIA labels for icons
- ARIA live regions for updates
- Descriptive link text
- Form labels associated with inputs

---

## 13. Animation & Transitions

### Timing Functions
```css
--ease-default: cubic-bezier(0.4, 0, 0.2, 1);
--ease-in:      cubic-bezier(0.4, 0, 1, 1);
--ease-out:     cubic-bezier(0, 0, 0.2, 1);
--ease-in-out:  cubic-bezier(0.4, 0, 0.2, 1);
```

### Duration
```css
--duration-fast:    100ms;   /* Micro-interactions */
--duration-normal:  150ms;   /* Buttons, hover */
--duration-medium:  200ms;   /* Dropdowns, tooltips */
--duration-slow:    300ms;   /* Modals, page transitions */
```

### Common Transitions
```css
/* Hover effects */
transition: background-color var(--duration-fast) var(--ease-default),
            border-color var(--duration-fast) var(--ease-default);

/* Dropdowns */
transition: opacity var(--duration-medium) var(--ease-out),
            transform var(--duration-medium) var(--ease-out);

/* Modal */
transition: opacity var(--duration-slow) var(--ease-out);
```

### Reduced Motion
```css
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```

---

## 14. Icons

### Icon Library
Use Lucide React icons for consistency.

### Common Icons
| Action | Icon |
|--------|------|
| Add | Plus |
| Edit | Pencil |
| Delete | Trash2 |
| View | Eye |
| Settings | Settings |
| Search | Search |
| Filter | Filter |
| Sort | ArrowUpDown |
| Menu | Menu |
| Close | X |
| Back | ArrowLeft |
| External | ExternalLink |
| Copy | Copy |
| Download | Download |
| Upload | Upload |
| Refresh | RefreshCw |
| Server | Server |
| Mail | Mail |
| Users | Users |
| Chart | BarChart3 |
| Check | Check |
| Warning | AlertTriangle |
| Error | AlertCircle |
| Info | Info |

### Icon Sizes
```css
--icon-sm: 16px;    /* Inline with text */
--icon-md: 20px;    /* Buttons, nav items */
--icon-lg: 24px;    /* Headers, empty states */
--icon-xl: 32px;    /* Feature highlights */
```

---

## 15. File Structure

### Component Organization
```
frontend/
├── components/
│   ├── ui/                    # Primitive components
│   │   ├── button.tsx
│   │   ├── input.tsx
│   │   ├── select.tsx
│   │   ├── card.tsx
│   │   ├── table.tsx
│   │   ├── modal.tsx
│   │   ├── dropdown.tsx
│   │   ├── badge.tsx
│   │   ├── tooltip.tsx
│   │   ├── tabs.tsx
│   │   ├── progress.tsx
│   │   └── skeleton.tsx
│   │
│   ├── layout/                # Layout components
│   │   ├── sidebar.tsx
│   │   ├── header.tsx
│   │   ├── page-header.tsx
│   │   └── app-shell.tsx
│   │
│   ├── charts/                # Data visualization
│   │   ├── line-chart.tsx
│   │   ├── bar-chart.tsx
│   │   ├── area-chart.tsx
│   │   └── metric-card.tsx
│   │
│   └── features/              # Feature-specific components
│       ├── servers/
│       ├── ips/
│       ├── domains/
│       ├── campaigns/
│       ├── sequences/
│       └── analytics/
│
├── styles/
│   ├── globals.css           # CSS variables, base styles
│   └── components.css        # Component-specific styles
│
└── lib/
    └── utils.ts              # Utility functions (cn, etc.)
```

---

## 16. Implementation Notes

### CSS Framework
Use Tailwind CSS with custom configuration matching this spec.

### Component Library
Build on shadcn/ui primitives, customized to match design spec.

### Fonts
- Inter: Google Fonts or self-hosted
- JetBrains Mono: Google Fonts or self-hosted

### Charts
Use Tremor or Recharts for data visualization.

### Icons
Use Lucide React for consistent iconography.

### Animations
Use Framer Motion for complex animations, CSS transitions for simple ones.

---

*Specification Version: 1.0*
*Last Updated: January 2026*
