"use client";

import { useRef, useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  ReputationMetrics,
  ReputationAlerts,
  IpReputationList,
  DomainHealthList,
  WarmupOverviewList,
  DeliverabilityList,
} from "@/components/reputation";
import {
  useReputationOverview,
  useIpReputations,
  useDomainHealths,
  useWarmupOverview,
  useDeliverability,
  useReputationAlerts,
  useTriggerBlacklistCheck,
  useTriggerDnsCheck,
  useAcknowledgeAlert,
  useDismissAlert,
} from "@/hooks/api/useReputation";
import { toast } from "sonner";

export default function ReputationPage() {
  const checkingDnsIdsRef = useRef(new Set<string>());
  const [checkingDnsIds, setCheckingDnsIds] = useState<string[]>([]);

  // Data hooks
  const { data: overview, isPending: isLoadingOverview } = useReputationOverview();
  const { data: ips, isPending: isLoadingIps } = useIpReputations();
  const { data: domains, isPending: isLoadingDomains } = useDomainHealths();
  const { data: warmup, isPending: isLoadingWarmup } = useWarmupOverview();
  const { data: deliverability, isPending: isLoadingDeliverability } = useDeliverability();
  const { data: alerts, isPending: isLoadingAlerts } = useReputationAlerts({ acknowledged: false });

  // Mutation hooks
  const { mutate: checkBlacklist, isPending: isCheckingBlacklist } = useTriggerBlacklistCheck();
  const checkDns = useTriggerDnsCheck();
  const { mutate: acknowledgeAlert, isPending: isAcknowledging } = useAcknowledgeAlert();
  const { mutate: dismissAlert, isPending: isDismissing } = useDismissAlert();

  const handleCheckBlacklist = (ipId: string) => {
    checkBlacklist(ipId, {
      onSuccess: () => {
        toast.success("Blacklist check completed");
      },
      onError: () => {
        toast.error("Failed to check blacklist");
      },
    });
  };

  const handleCheckDns = async (domainId: string) => {
    if (checkingDnsIdsRef.current.has(domainId)) return;

    checkingDnsIdsRef.current.add(domainId);
    setCheckingDnsIds([...checkingDnsIdsRef.current]);

    try {
      await checkDns.mutateAsync(domainId);
      toast.success("DNS check completed");
    } catch {
      toast.error("Failed to check DNS");
    } finally {
      checkingDnsIdsRef.current.delete(domainId);
      setCheckingDnsIds([...checkingDnsIdsRef.current]);
    }
  };

  const handleAcknowledgeAlert = (alertId: string) => {
    acknowledgeAlert(alertId, {
      onSuccess: () => {
        toast.success("Alert acknowledged");
      },
      onError: () => {
        toast.error("Failed to acknowledge alert");
      },
    });
  };

  const handleDismissAlert = (alertId: string) => {
    dismissAlert(alertId, {
      onSuccess: () => {
        toast.success("Alert dismissed");
      },
      onError: () => {
        toast.error("Failed to dismiss alert");
      },
    });
  };

  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4 space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">Reputation</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Monitor IP reputation, domain health, warmup progress, and deliverability
        </p>
      </div>

      {/* Overview Metrics */}
      <ReputationMetrics stats={overview} isLoading={isLoadingOverview} />

      {/* Active Alerts */}
      {!isLoadingAlerts && alerts && alerts.length > 0 && (
        <div>
          <h2 className="text-lg font-medium mb-3">Active Alerts</h2>
          <ReputationAlerts
            alerts={alerts}
            isLoading={isLoadingAlerts}
            onAcknowledge={handleAcknowledgeAlert}
            onDismiss={handleDismissAlert}
            isAcknowledging={isAcknowledging}
            isDismissing={isDismissing}
          />
        </div>
      )}

      {/* Tabs */}
      <Tabs defaultValue="ips">
        <TabsList>
          <TabsTrigger value="ips">IPs</TabsTrigger>
          <TabsTrigger value="domains">Domains</TabsTrigger>
          <TabsTrigger value="warmup">Warmup</TabsTrigger>
          <TabsTrigger value="deliverability">Deliverability</TabsTrigger>
        </TabsList>

        <TabsContent value="ips">
          <IpReputationList
            ips={ips}
            isLoading={isLoadingIps}
            onCheckBlacklist={handleCheckBlacklist}
            isCheckingBlacklist={isCheckingBlacklist}
          />
        </TabsContent>

        <TabsContent value="domains">
          <DomainHealthList
            domains={domains}
            isLoading={isLoadingDomains}
            onCheckDns={handleCheckDns}
            checkingDnsIds={checkingDnsIds}
          />
        </TabsContent>

        <TabsContent value="warmup">
          <WarmupOverviewList inboxes={warmup} isLoading={isLoadingWarmup} />
        </TabsContent>

        <TabsContent value="deliverability">
          <DeliverabilityList
            providers={deliverability}
            isLoading={isLoadingDeliverability}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
