"use client";

import { Card, CardContent } from '@/components/ui/card';
import { ProviderDeliverabilityStats } from "@shared/types/src";
import { cn } from "@/lib/utils";

interface DeliverabilityListProps {
  providers: ProviderDeliverabilityStats[] | undefined;
  isLoading?: boolean;
}

function getProviderIcon(provider: string) {
  switch (provider.toLowerCase()) {
    case "gmail":
      return "G";
    case "outlook":
    case "microsoft":
      return "M";
    case "yahoo":
      return "Y";
    default:
      return provider[0]?.toUpperCase() || "?";
  }
}

function getDeliveryRateColor(rate: number) {
  if (rate >= 95) return "text-green-600";
  if (rate >= 90) return "text-neutral-600";
  if (rate >= 80) return "text-yellow-600";
  return "text-red-600";
}

export function DeliverabilityList({
  providers,
  isLoading,
}: DeliverabilityListProps) {
  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="animate-pulse space-y-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-16 bg-gray-100 rounded" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!providers || providers.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center text-muted-foreground py-8">
            No deliverability data yet. Start sending emails to see provider
            statistics.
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
                  Provider
                </th>
                <th className="px-4 py-3 text-right text-sm font-medium text-muted-foreground">
                  Sent
                </th>
                <th className="px-4 py-3 text-right text-sm font-medium text-muted-foreground">
                  Delivered
                </th>
                <th className="px-4 py-3 text-right text-sm font-medium text-muted-foreground">
                  Bounced
                </th>
                <th className="px-4 py-3 text-right text-sm font-medium text-muted-foreground">
                  Open Rate
                </th>
              </tr>
            </thead>
            <tbody>
              {providers.map((provider) => (
                <tr
                  key={provider.provider}
                  className="border-b last:border-0 hover:bg-muted/25"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-sm font-semibold">
                        {getProviderIcon(provider.provider)}
                      </span>
                      <span className="font-medium capitalize">
                        {provider.provider}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-sm">
                    {provider.sent.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span
                      className={cn(
                        "font-medium",
                        getDeliveryRateColor(provider.deliveryRate)
                      )}
                    >
                      {provider.deliveryRate}%
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-sm text-muted-foreground">
                    {provider.bounced.toLocaleString()} (
                    {provider.sent > 0
                      ? Math.round((provider.bounced / provider.sent) * 100)
                      : 0}
                    %)
                  </td>
                  <td className="px-4 py-3 text-right text-sm">
                    {provider.openRate}%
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

export default DeliverabilityList;
