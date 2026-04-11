"use client";

import { Card, CardContent } from '@/components/ui/card';
import { Button } from "@/components/ui/button";
import { AuthStatusBadge } from "./AuthStatusBadge";
import { DomainHealthWithDetails, AuthenticationStatus } from "@shared/types/src";
import Link from "next/link";

interface DomainHealthListProps {
  domains: DomainHealthWithDetails[] | undefined;
  isLoading?: boolean;
  onCheckDns?: (domainId: string) => void;
  checkingDnsIds?: readonly string[];
}

export function DomainHealthList({
  domains,
  isLoading,
  onCheckDns,
  checkingDnsIds = [],
}: DomainHealthListProps) {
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

  if (!domains || domains.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center text-muted-foreground py-8">
            No domains found. Add domains to start tracking DNS health.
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
                  Domain
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  SPF
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  DKIM
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  DMARC
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                  Score
                </th>
                <th className="px-4 py-3 text-right text-sm font-medium text-muted-foreground">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {domains.map((domain) => {
                const auth = domain.authStatus as AuthenticationStatus;
                const neverChecked = !domain.id;
                const isCheckingDomain = checkingDnsIds.includes(domain.domainId);
                return (
                  <tr
                    key={domain.domainId}
                    className="border-b last:border-0 hover:bg-muted/25"
                  >
                    <td className="px-4 py-3">
                      <span className="font-medium">{domain.name}</span>
                    </td>
                    <td className="px-4 py-3">
                      <AuthStatusBadge
                        unknown={neverChecked}
                        valid={auth?.spf?.valid ?? false}
                        label={neverChecked ? "Unknown" : auth?.spf?.valid ? "Pass" : "Fail"}
                        size="sm"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <AuthStatusBadge
                        unknown={neverChecked}
                        valid={auth?.dkim?.valid ?? false}
                        label={neverChecked ? "Unknown" : auth?.dkim?.valid ? "Pass" : "Fail"}
                        size="sm"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <AuthStatusBadge
                        unknown={neverChecked}
                        valid={auth?.dmarc?.valid ?? false}
                        label={neverChecked ? "Unknown" : auth?.dmarc?.valid ? "Pass" : "Fail"}
                        size="sm"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-sm font-medium">
                        {neverChecked ? "-" : `${domain.authScore}%`}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {onCheckDns && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onCheckDns(domain.domainId)}
                            disabled={isCheckingDomain}
                          >
                            {isCheckingDomain ? "Verifying..." : "Verify"}
                          </Button>
                        )}
                        <Link href={`/dashboard/reputation/domains/${domain.domainId}`}>
                          <Button variant="ghost" size="sm">
                            View
                          </Button>
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

export default DomainHealthList;
