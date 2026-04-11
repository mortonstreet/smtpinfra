"use client";

import { useParams, useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { WarmupProgressBar } from "@/components/reputation";
import { useWarmupStats, useWarmupHistory } from "@/hooks/api/useReputation";
import { cn } from "@/lib/utils";
import Link from "next/link";

function getInboxRateColor(rate: number) {
  if (rate >= 80) return "text-green-600";
  if (rate >= 60) return "text-yellow-600";
  return "text-red-600";
}

export default function WarmupDetailPage() {
  const params = useParams();
  const router = useRouter();
  const inboxId = params.inboxId as string;

  const { data: stats, isPending: isLoading } = useWarmupStats(inboxId);
  const { data: history } = useWarmupHistory(inboxId, 30);

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl py-2 sm:py-4 space-y-6">
        <div className="animate-pulse">
          <div className="h-8 bg-muted rounded w-48 mb-2" />
          <div className="h-4 bg-muted rounded w-64" />
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-24 bg-muted rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="text-center py-12">
        <h2 className="text-xl font-semibold mb-2">Inbox Not Found</h2>
        <p className="text-muted-foreground mb-4">
          The requested inbox could not be found.
        </p>
        <Link href="/dashboard/reputation">
          <Button>Back to Reputation</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.back()}
              className="mr-2"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Button>
            <h1 className="text-2xl font-semibold">{stats.email}</h1>
          </div>
          <p className="text-muted-foreground">{stats.domainName}</p>
        </div>
        <Link href="/dashboard/mailboxes">
          <Button variant="outline">Manage Inbox</Button>
        </Link>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Warmup Day</div>
          <div className="text-2xl font-semibold mt-1">{stats.warmupDay}</div>
          <div className="mt-2">
            <WarmupProgressBar day={stats.warmupDay} showLabel={false} />
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Inbox Rate</div>
          <div className={cn("text-2xl font-semibold mt-1", getInboxRateColor(stats.inboxRate))}>
            {stats.inboxRate}%
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Sent (latest)</div>
          <div className="text-2xl font-semibold mt-1">{stats.sent}</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Spam (latest)</div>
          <div className={cn("text-2xl font-semibold mt-1", stats.spam > 0 ? "text-red-600" : "text-green-600")}>
            {stats.spam}
          </div>
        </Card>
      </div>

      {/* Latest Stats Breakdown */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle>Latest Day Breakdown</CardTitle>
        </CardHeader>
        <CardContent className="divide-y p-0">
          {[
            { label: "Sent", value: stats.sent },
            { label: "Landed in Inbox", value: stats.inbox },
            { label: "Landed in Spam", value: stats.spam },
            { label: "Replies", value: stats.replies },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between px-4 py-3">
              <span className="text-sm text-muted-foreground">{row.label}</span>
              <span className="text-sm font-medium">{row.value}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* History */}
      {history && history.length > 0 ? (
        <Card>
          <CardHeader className="border-b">
            <CardTitle>30-Day History</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Date</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Sent</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Inbox</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Spam</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Inbox Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((row, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="px-4 py-3 text-sm">
                        {new Date(row.date).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-sm">{row.sent}</td>
                      <td className="px-4 py-3 text-sm">{row.inbox}</td>
                      <td className="px-4 py-3 text-sm">{row.spam}</td>
                      <td className="px-4 py-3">
                        <span className={cn("text-sm font-medium", getInboxRateColor(row.inboxRate))}>
                          {row.inboxRate}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            No history yet. Data will appear as warmup runs.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
