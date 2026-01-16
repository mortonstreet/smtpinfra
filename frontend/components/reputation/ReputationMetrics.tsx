"use client";

import { Card } from '@/components/ui/card';
import { cn } from "@/lib/utils";
import { ReputationOverviewStats } from "@shared/types/src";

interface ReputationMetricsProps {
  stats: ReputationOverviewStats | undefined;
  isLoading?: boolean;
}

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  status?: "good" | "warning" | "bad";
  isLoading?: boolean;
}

function MetricCard({ title, value, subtitle, status, isLoading }: MetricCardProps) {
  const statusColors = {
    good: "text-green-600",
    warning: "text-yellow-600",
    bad: "text-red-600",
  };

  if (isLoading) {
    return (
      <Card className="p-4">
        <div className="animate-pulse">
          <div className="h-4 bg-gray-200 rounded w-20 mb-2" />
          <div className="h-8 bg-gray-200 rounded w-16" />
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="text-sm text-muted-foreground">{title}</div>
      <div
        className={cn(
          "text-2xl font-semibold mt-1",
          status ? statusColors[status] : ""
        )}
      >
        {value}
      </div>
      {subtitle && (
        <div className="text-xs text-muted-foreground mt-1">{subtitle}</div>
      )}
    </Card>
  );
}

export function ReputationMetrics({ stats, isLoading }: ReputationMetricsProps) {
  const ipsStatus = stats
    ? stats.ipsClean === stats.ipsTotal
      ? "good"
      : stats.ipsClean < stats.ipsTotal / 2
      ? "bad"
      : "warning"
    : undefined;

  const domainsStatus = stats
    ? stats.domainsValid === stats.domainsTotal
      ? "good"
      : stats.domainsValid < stats.domainsTotal / 2
      ? "bad"
      : "warning"
    : undefined;

  const inboxRateStatus = stats
    ? stats.avgInboxRate >= 80
      ? "good"
      : stats.avgInboxRate >= 60
      ? "warning"
      : "bad"
    : undefined;

  const alertsStatus = stats
    ? stats.activeAlerts === 0
      ? "good"
      : stats.activeAlerts <= 2
      ? "warning"
      : "bad"
    : undefined;

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <MetricCard
        title="IPs Clean"
        value={stats ? `${stats.ipsClean}/${stats.ipsTotal}` : "-"}
        status={ipsStatus}
        isLoading={isLoading}
      />
      <MetricCard
        title="Domains Valid"
        value={stats ? `${stats.domainsValid}/${stats.domainsTotal}` : "-"}
        status={domainsStatus}
        isLoading={isLoading}
      />
      <MetricCard
        title="Inbox Rate"
        value={stats ? `${stats.avgInboxRate.toFixed(1)}%` : "-"}
        status={inboxRateStatus}
        isLoading={isLoading}
      />
      <MetricCard
        title="Alerts"
        value={stats?.activeAlerts ?? "-"}
        status={alertsStatus}
        isLoading={isLoading}
      />
    </div>
  );
}

export default ReputationMetrics;
