"use client";

import { Button } from "@/components/ui/button";
import { ReputationAlertResponse } from "@shared/types/src";
import { cn } from "@/lib/utils";

interface ReputationAlertsProps {
  alerts: ReputationAlertResponse[] | undefined;
  isLoading?: boolean;
  onAcknowledge?: (alertId: string) => void;
  onDismiss?: (alertId: string) => void;
  isAcknowledging?: boolean;
  isDismissing?: boolean;
}

function getSeverityStyles(severity: string) {
  switch (severity) {
    case "critical":
      return {
        bg: "bg-destructive/5 border-red-200",
        icon: "text-red-600",
        badge: "bg-red-100 text-destructive",
      };
    case "warning":
      return {
        bg: "bg-amber-500/5 border-yellow-200",
        icon: "text-yellow-600",
        badge: "bg-yellow-100 text-amber-700",
      };
    default:
      return {
        bg: "bg-muted/50 border-border",
        icon: "text-neutral-600",
        badge: "bg-neutral-100 text-muted-foreground",
      };
  }
}

function formatTimeAgo(date: Date) {
  const now = new Date();
  const diff = now.getTime() - new Date(date).getTime();
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days} day${days > 1 ? "s" : ""} ago`;
  if (hours > 0) return `${hours} hour${hours > 1 ? "s" : ""} ago`;
  return "Just now";
}

export function ReputationAlerts({
  alerts,
  isLoading,
  onAcknowledge,
  onDismiss,
  isAcknowledging,
  isDismissing,
}: ReputationAlertsProps) {
  if (isLoading) {
    return (
      <div className="animate-pulse space-y-3">
        {[...Array(2)].map((_, i) => (
          <div key={i} className="h-20 bg-muted rounded-lg" />
        ))}
      </div>
    );
  }

  const activeAlerts = alerts?.filter((a) => !a.acknowledgedAt) || [];

  if (activeAlerts.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {activeAlerts.map((alert) => {
        const styles = getSeverityStyles(alert.severity);
        return (
          <div
            key={alert.id}
            className={cn(
              "flex items-start gap-4 rounded-lg border p-4",
              styles.bg
            )}
          >
            <div className={cn("mt-0.5", styles.icon)}>
              {alert.severity === "critical" ? (
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                  />
                </svg>
              ) : (
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span
                  className={cn(
                    "inline-flex items-center px-2 py-0.5 rounded text-xs font-medium uppercase",
                    styles.badge
                  )}
                >
                  {alert.severity}
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatTimeAgo(alert.createdAt)}
                </span>
              </div>
              <p className="text-sm font-medium text-foreground">
                {alert.message}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onAcknowledge && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onAcknowledge(alert.id)}
                  disabled={isAcknowledging}
                >
                  View
                </Button>
              )}
              {onDismiss && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onDismiss(alert.id)}
                  disabled={isDismissing}
                >
                  Dismiss
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default ReputationAlerts;
