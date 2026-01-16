"use client";

import { useState } from "react";
import { Page } from "@/components/dashboard/Page";
import { MetricCardsGrid } from "@/components/dashboard/metrics";
import { SendingActivityChart } from "@/components/dashboard/charts";
import { CampaignPerformanceTable } from "@/components/dashboard/tables";
import { InfrastructureHealthCard, WarmupStatusCard } from "@/components/dashboard/infrastructure";
import { DateRangeSelector, useDateRange } from "@/components/dashboard/filters";
import {
  useDashboardOverview,
  useDashboardTimeline,
  useDashboardCampaigns,
  useDashboardInfrastructure,
} from "@/hooks/api/useDashboard";
import { Loader2 } from "lucide-react";

export default function DashboardPage() {
  const {
    preset,
    start,
    end,
    comparePrevious,
    setPreset,
    setDateRange,
    setComparePrevious,
  } = useDateRange("7d");

  const [campaignPage, setCampaignPage] = useState(1);

  const { data: overviewData, isLoading: isOverviewLoading } = useDashboardOverview({
    start,
    end,
    comparePrevious,
  });

  const { data: timelineData, isLoading: isTimelineLoading } = useDashboardTimeline({
    start,
    end,
    granularity: preset === "today" ? "hour" : "day",
  });

  const { data: campaignsData, isLoading: isCampaignsLoading } = useDashboardCampaigns({
    start,
    end,
    page: campaignPage,
    limit: 5,
  });

  const { data: infrastructureData, isLoading: isInfrastructureLoading } =
    useDashboardInfrastructure();

  const isLoading =
    isOverviewLoading || isTimelineLoading || isCampaignsLoading || isInfrastructureLoading;

  return (
    <Page title="Dashboard" subtitle="Overview of your email sending performance">
      <div className="space-y-6">
        <DateRangeSelector
          preset={preset}
          start={start}
          end={end}
          comparePrevious={comparePrevious}
          onPresetChange={setPreset}
          onDateChange={setDateRange}
          onCompareChange={setComparePrevious}
        />

        {isLoading && !overviewData ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {overviewData?.metrics && <MetricCardsGrid metrics={overviewData.metrics} />}

            {timelineData?.data && (
              <SendingActivityChart
                data={timelineData.data}
                granularity={timelineData.granularity}
              />
            )}

            {campaignsData?.campaigns && (
              <CampaignPerformanceTable
                campaigns={campaignsData.campaigns}
                pagination={campaignsData.pagination}
                onPageChange={setCampaignPage}
              />
            )}

            {infrastructureData?.infrastructure && (
              <div className="grid gap-6 md:grid-cols-2">
                <InfrastructureHealthCard
                  infrastructure={infrastructureData.infrastructure}
                />
                <WarmupStatusCard
                  inboxes={infrastructureData.infrastructure.inboxes}
                />
              </div>
            )}
          </>
        )}
      </div>
    </Page>
  );
}
