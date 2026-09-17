'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Page } from '@/components/dashboard/Page'
import { MetricCardsGrid } from '@/components/dashboard/metrics'
import { SendingActivityChart } from '@/components/dashboard/charts'
import { ProviderSpikePanel } from '@/components/dashboard/ProviderSpikePanel'
import { useActiveOrganization } from '@/hooks/useActiveOrganization'
import {
  InfrastructureHealthCard,
  WarmupStatusCard,
} from '@/components/dashboard/infrastructure'
import { DateRangeSelector, useDateRange } from '@/components/dashboard/filters'
import {
  useDashboardOverview,
  useDashboardTimeline,
  useDashboardInfrastructure,
} from '@/hooks/api/useDashboard'
import { useDomains } from '@/hooks/api/useServers'
import { useMailboxes } from '@/hooks/api/useMailboxes'
import { useClients } from '@/hooks/api/useSettings'
import { Loader2, Search } from 'lucide-react'

export default function DashboardPage() {
  const { activeOrganization } = useActiveOrganization()
  const organizationId = activeOrganization?.id
  const {
    preset,
    start,
    end,
    comparePrevious,
    setPreset,
    setDateRange,
    setComparePrevious,
  } = useDateRange('7d')

  const [infrastructureSearch, setInfrastructureSearch] = useState('')
  const [clientFilter, setClientFilter] = useState('all')
  const selectedClientId = clientFilter === 'all' ? undefined : clientFilter

  const { data: overviewData, isLoading: isOverviewLoading } =
    useDashboardOverview({
      start,
      end,
      comparePrevious,
    })

  const { data: timelineData, isLoading: isTimelineLoading } =
    useDashboardTimeline({
      start,
      end,
      granularity: preset === 'today' ? 'hour' : 'day',
    })

  const { data: infrastructureData, isLoading: isInfrastructureLoading } =
    useDashboardInfrastructure()
  const { data: domains } = useDomains(undefined, selectedClientId, {
    search: infrastructureSearch || undefined,
    limit: 25,
  })
  const { data: mailboxes } = useMailboxes(selectedClientId)
  const { data: clients } = useClients()

  const filteredMailboxes = useMemo(() => {
    const query = infrastructureSearch.trim().toLowerCase()
    return (mailboxes ?? [])
      .filter((mailbox) => {
        if (!query) return true
        return [
          mailbox.email,
          mailbox.displayName,
          mailbox.domainName,
          mailbox.serverName,
          mailbox.clientName,
        ]
          .filter(Boolean)
          .some((value) => value!.toLowerCase().includes(query))
      })
      .slice(0, 25)
  }, [infrastructureSearch, mailboxes])

  const activeMailboxCount = (mailboxes ?? []).filter(
    (mailbox) => mailbox.status === 'active',
  ).length

  const isLoading =
    isOverviewLoading || isTimelineLoading || isInfrastructureLoading

  return (
    <Page
      title="Dashboard"
      subtitle="Overview of your email sending performance"
    >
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
            {overviewData?.metrics && (
              <MetricCardsGrid metrics={overviewData.metrics} />
            )}

            {/* Rejection rate per receiving provider, above the generic
                activity chart: a provider-specific reputation problem is
                invisible in an aggregate number, and invisible entirely in the
                sending platform's own reporting. */}
            {organizationId && (
              <ProviderSpikePanel organizationId={organizationId} />
            )}

            {timelineData?.data && (
              <SendingActivityChart
                data={timelineData.data}
                granularity={timelineData.granularity}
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

            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h2 className="font-semibold text-foreground">
                      Active Infrastructure Map
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {domains?.length ?? 0} domains and {activeMailboxCount}{' '}
                      active inboxes in scope.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative sm:w-72">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <input
                        value={infrastructureSearch}
                        onChange={(event) =>
                          setInfrastructureSearch(event.target.value)
                        }
                        placeholder="Search domain, inbox, server, client..."
                        className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <select
                      value={clientFilter}
                      onChange={(event) => setClientFilter(event.target.value)}
                      className="h-10 rounded-lg border border-border bg-background px-3 text-sm"
                    >
                      <option value="all">All clients</option>
                      {clients?.map((client) => (
                        <option key={client.id} value={client.id}>
                          {client.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid gap-0 lg:grid-cols-2">
                <div className="border-b border-border p-4 lg:border-b-0 lg:border-r">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-medium text-foreground">
                      Domains
                    </h3>
                    <Link
                      href="/dashboard/domains"
                      className="text-xs text-primary hover:underline"
                    >
                      Manage domains
                    </Link>
                  </div>
                  <div className="max-h-80 space-y-2 overflow-y-auto">
                    {(domains ?? []).length === 0 ? (
                      <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
                        No domains match this view.
                      </p>
                    ) : (
                      domains?.map((domain) => (
                        <Link
                          key={domain.id}
                          href={`/dashboard/servers/${domain.serverId}`}
                          className="block rounded-lg border border-border p-3 transition-colors hover:bg-muted/40"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">
                                {domain.name}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {domain.clientName || 'No client'} on{' '}
                                {domain.serverName || domain.serverId}
                              </p>
                            </div>
                            <span className="text-xs text-muted-foreground">
                              {domain.inboxCount ?? 0} inboxes
                            </span>
                          </div>
                        </Link>
                      ))
                    )}
                  </div>
                </div>

                <div className="p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-medium text-foreground">
                      Inboxes
                    </h3>
                    <Link
                      href="/dashboard/mailboxes"
                      className="text-xs text-primary hover:underline"
                    >
                      Manage inboxes
                    </Link>
                  </div>
                  <div className="max-h-80 space-y-2 overflow-y-auto">
                    {filteredMailboxes.length === 0 ? (
                      <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
                        No inboxes match this view.
                      </p>
                    ) : (
                      filteredMailboxes.map((mailbox) => (
                        <Link
                          key={mailbox.id}
                          href="/dashboard/mailboxes"
                          className="block rounded-lg border border-border p-3 transition-colors hover:bg-muted/40"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">
                                {mailbox.email}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {mailbox.domainName || 'No domain'} on{' '}
                                {mailbox.serverName || mailbox.serverId}
                              </p>
                            </div>
                            <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-700">
                              {mailbox.status}
                            </span>
                          </div>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </Page>
  )
}
