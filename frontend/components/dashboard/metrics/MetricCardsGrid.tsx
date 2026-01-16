'use client';

import { MetricCard } from './MetricCard';
import type { DashboardMetrics } from '@shared/types/src';

interface MetricCardsGridProps {
  metrics: DashboardMetrics;
}

export function MetricCardsGrid({ metrics }: MetricCardsGridProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <MetricCard label="Sent" value={metrics.sent} />
        <MetricCard label="Delivered" value={metrics.delivered} />
        <MetricCard label="Opened" value={metrics.opened} />
        <MetricCard label="Clicked" value={metrics.clicked} />
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <MetricCard label="Replied" value={metrics.replied} />
        <MetricCard label="Bounced" value={metrics.bounced} invertChange />
        <MetricCard label="Open Rate" value={metrics.openRate} format="percent" />
        <MetricCard label="Bounce Rate" value={metrics.bounceRate} format="percent" invertChange />
      </div>
    </div>
  );
}
