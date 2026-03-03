"use client";

import { useParams, useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from "@/components/ui/button";
import { ReputationScoreBadge, BlacklistStatusBadge } from "@/components/reputation";
import {
  useIpReputation,
  useIpReputationHistory,
  useTriggerBlacklistCheck,
} from "@/hooks/api/useReputation";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { BlacklistStatus, BLACKLIST_PROVIDERS } from "@shared/types/src";
import Link from "next/link";

export default function IpDetailPage() {
  const params = useParams();
  const router = useRouter();
  const ipId = params.ipId as string;

  const { data: ip, isLoading } = useIpReputation(ipId);
  const { data: history } = useIpReputationHistory(ipId, 30);
  const { mutate: checkBlacklist, isPending: isChecking } = useTriggerBlacklistCheck();

  const handleCheckBlacklist = () => {
    checkBlacklist(ipId, {
      onSuccess: () => {
        toast.success("Blacklist check completed");
      },
      onError: () => {
        toast.error("Failed to check blacklist");
      },
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="animate-pulse">
          <div className="h-8 bg-gray-200 rounded w-48 mb-2" />
          <div className="h-4 bg-gray-200 rounded w-64" />
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-24 bg-gray-100 rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (!ip) {
    return (
      <div className="text-center py-12">
        <h2 className="text-xl font-semibold mb-2">IP Not Found</h2>
        <p className="text-muted-foreground mb-4">
          The requested IP address could not be found.
        </p>
        <Link href="/dashboard/reputation">
          <Button>Back to Reputation</Button>
        </Link>
      </div>
    );
  }

  const blacklistStatus = (ip.blacklistStatus || []) as BlacklistStatus[];
  const metrics = ip.metrics;

  return (
    <div className="space-y-6">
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
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </Button>
            <h1 className="text-2xl font-semibold font-mono">{ip.address}</h1>
          </div>
          <p className="text-muted-foreground">{ip.serverName}</p>
        </div>
        <Button onClick={handleCheckBlacklist} disabled={isChecking}>
          {isChecking ? "Checking..." : "Check All Blacklists"}
        </Button>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Rep. Score</div>
          <div className="mt-2">
            <ReputationScoreBadge score={ip.score} size="lg" />
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Sent Today</div>
          <div className="text-2xl font-semibold mt-1">
            {metrics?.totalSent?.toLocaleString() || 0}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Delivered</div>
          <div
            className={cn(
              "text-2xl font-semibold mt-1",
              !metrics?.totalSent
                ? "text-muted-foreground"
                : (metrics?.deliveryRate || 0) >= 90
                ? "text-green-600"
                : (metrics?.deliveryRate || 0) >= 80
                ? "text-yellow-600"
                : "text-red-600"
            )}
          >
            {metrics?.totalSent ? `${metrics.deliveryRate?.toFixed(1)}%` : "N/A"}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Bounced</div>
          <div
            className={cn(
              "text-2xl font-semibold mt-1",
              !metrics?.totalSent
                ? "text-muted-foreground"
                : (metrics?.bounceRate || 0) <= 2
                ? "text-green-600"
                : (metrics?.bounceRate || 0) <= 5
                ? "text-yellow-600"
                : "text-red-600"
            )}
          >
            {metrics?.totalSent ? `${metrics.bounceRate?.toFixed(1)}%` : "N/A"}
          </div>
        </Card>
      </div>

      {/* Blacklist Status */}
      <Card>
        <CardHeader className="border-b">
          <div className="flex items-center justify-between">
            <CardTitle>Blacklist Status</CardTitle>
            <span className="text-sm text-muted-foreground">
              Last check:{" "}
              {ip.checkedAt
                ? new Date(ip.checkedAt).toLocaleString()
                : "Never"}
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y">
            {BLACKLIST_PROVIDERS.map((provider) => {
              const status = blacklistStatus.find(
                (b) => b.provider === provider.code
              );
              const isListed = status?.listed ?? false;

              return (
                <div
                  key={provider.code}
                  className="flex items-center justify-between px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-medium">{provider.name}</span>
                    <span
                      className={cn(
                        "text-xs px-2 py-0.5 rounded-full",
                        provider.importance === "critical"
                          ? "bg-red-100 text-red-700"
                          : provider.importance === "high"
                          ? "bg-orange-100 text-orange-700"
                          : "bg-gray-100 text-gray-700"
                      )}
                    >
                      {provider.importance}
                    </span>
                  </div>
                  <div className="flex items-center gap-4">
                    <BlacklistStatusBadge
                      listed={isListed}
                      provider={status?.listType}
                    />
                    {isListed && status?.delistUrl && (
                      <a
                        href={status.delistUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-primary hover:underline"
                      >
                        Request Delist
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Reputation History */}
      <Card>
        <CardHeader>
          <CardTitle>Reputation History (30 days)</CardTitle>
        </CardHeader>
        <CardContent>
          {history && history.length > 0 ? (
            <div className="h-48 flex items-end gap-1">
              {history.map((point, i) => (
                <div
                  key={i}
                  className="flex-1 bg-neutral-700 rounded-t hover:bg-neutral-900 transition-colors"
                  style={{ height: `${point.score}%` }}
                  title={`${new Date(point.date).toLocaleDateString()}: ${point.score}/100`}
                />
              ))}
            </div>
          ) : (
            <div className="h-48 flex items-center justify-center text-muted-foreground">
              No history data available yet. Run a blacklist check to start
              tracking.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
