"use client";

import { Card, CardContent } from '@/components/ui/card';
import { Button } from "@/components/ui/button";
import { ReputationScoreBadge } from "./ReputationScoreBadge";
import { BlacklistStatusBadge } from "./BlacklistStatusBadge";
import { IpReputationWithDetails } from "@shared/types/src";
import Link from "next/link";

interface IpReputationListProps {
  ips: IpReputationWithDetails[] | undefined;
  isLoading?: boolean;
  onCheckBlacklist?: (ipId: string) => void;
  isCheckingBlacklist?: boolean;
}

export function IpReputationList({
  ips,
  isLoading,
  onCheckBlacklist,
  isCheckingBlacklist,
}: IpReputationListProps) {
  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="animate-pulse space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-16 bg-gray-100 rounded" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!ips || ips.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center text-muted-foreground py-8">
            No IP addresses found. Add servers to start tracking IP reputation.
          </div>
        </CardContent>
      </Card>
    );
  }

  const hasBlacklistIssue = (ip: IpReputationWithDetails) => {
    return ip.blacklistStatus.some((b) => b.listed);
  };

  return (
    <Card>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  IP Address
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  Server
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  Score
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
              {ips.map((ip) => (
                <tr
                  key={ip.ipAddressId}
                  className="border-b last:border-0 hover:bg-muted/25"
                >
                  <td className="px-4 py-3">
                    <span className="font-mono text-sm">{ip.address}</span>
                  </td>
                  <td className="px-4 py-3 text-sm text-muted-foreground">
                    {ip.serverName}
                  </td>
                  <td className="px-4 py-3">
                    <ReputationScoreBadge score={ip.score} size="sm" />
                  </td>
                  <td className="px-4 py-3">
                    <BlacklistStatusBadge
                      listed={hasBlacklistIssue(ip)}
                      size="sm"
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {onCheckBlacklist && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onCheckBlacklist(ip.ipAddressId)}
                          disabled={isCheckingBlacklist}
                        >
                          Check
                        </Button>
                      )}
                      <Link href={`/dashboard/reputation/ips/${ip.ipAddressId}`}>
                        <Button variant="ghost" size="sm">
                          View
                        </Button>
                      </Link>
                    </div>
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

export default IpReputationList;
