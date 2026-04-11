"use client";

import { Card, CardContent } from '@/components/ui/card';
import { Button } from "@/components/ui/button";
import { WarmupProgressBar } from "./WarmupProgressBar";
import { WarmupStatsWithDetails } from "@shared/types/src";
import Link from "next/link";
import { cn } from "@/lib/utils";

interface WarmupOverviewListProps {
  inboxes: WarmupStatsWithDetails[] | undefined;
  isLoading?: boolean;
}

function getStatusColor(status: string) {
  switch (status) {
    case "active":
      return "bg-green-500";
    case "warming":
      return "bg-yellow-500";
    case "paused":
      return "bg-muted-foreground";
    default:
      return "bg-border";
  }
}

function getInboxRateColor(rate: number) {
  if (rate >= 80) return "text-green-600";
  if (rate >= 60) return "text-yellow-600";
  return "text-red-600";
}

export function WarmupOverviewList({ inboxes, isLoading }: WarmupOverviewListProps) {
  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="animate-pulse space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-16 bg-muted rounded" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!inboxes || inboxes.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center text-muted-foreground py-8">
            No inboxes warming up. Enable warmup on inboxes to track progress.
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  Inbox
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  Day
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  Inbox Rate
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  Progress
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  Status
                </th>
                <th className="px-4 py-3 text-right text-sm font-medium text-muted-foreground">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {inboxes.map((inbox) => (
                <tr
                  key={inbox.inboxId}
                  className="border-b last:border-0 hover:bg-muted/25"
                >
                  <td className="px-4 py-3">
                    <div>
                      <span className="font-medium">{inbox.email}</span>
                      <div className="text-xs text-muted-foreground">
                        {inbox.domainName}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm">{inbox.warmupDay}</td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "font-medium",
                        getInboxRateColor(inbox.inboxRate)
                      )}
                    >
                      {inbox.inboxRate}%
                    </span>
                  </td>
                  <td className="px-4 py-3 w-40">
                    <WarmupProgressBar
                      day={inbox.warmupDay}
                      showLabel={false}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 text-sm capitalize">
                      <span
                        className={cn(
                          "h-2 w-2 rounded-full",
                          getStatusColor(inbox.status)
                        )}
                      />
                      {inbox.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/dashboard/reputation/warmup/${inbox.inboxId}`}>
                      <Button variant="ghost" size="sm">
                        View
                      </Button>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

export default WarmupOverviewList;
