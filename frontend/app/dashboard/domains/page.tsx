'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle,
  Cloud,
  Globe,
  MoreVertical,
  Plus,
  Search,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react'
import Link from 'next/link'
import AddDomainModal from '@/components/servers/AddDomainModal'
import BulkImportDomainsModal from '@/components/servers/BulkImportDomainsModal'
import DnsRecordsModal from '@/components/servers/DnsRecordsModal'
import PorkbunDomainSyncModal from '@/components/servers/PorkbunDomainSyncModal'
import DomainRenewalsPanel from '@/components/domains/DomainRenewalsPanel'
import {
  getDomainDnsStatusSummary,
  parseDomainDnsStatus,
} from '@/lib/domain-dns-status'
import { SearchSelect } from '@/components/ui/search-select'
import {
  useBulkDomainOperation,
  useDeleteDomain,
  useDomains,
  useProvisionDomainDns,
  useServers,
  type Domain,
} from '@/hooks/api/useServers'
import { useClients } from '@/hooks/api/useSettings'
import { toast } from 'sonner'

function useDebouncedValue<T>(value: T, delay: number) {
  const [debouncedValue, setDebouncedValue] = useState(value)

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedValue(value), delay)
    return () => window.clearTimeout(timeout)
  }, [value, delay])

  return debouncedValue
}

const BULK_PROVISION_CONCURRENCY = 3

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<void>,
) {
  let nextIndex = 0
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const item = items[nextIndex]
        nextIndex += 1
        await task(item)
      }
    },
  )

  await Promise.all(workers)
}

function DnsStatusBadge({ domain }: { domain: Domain }) {
  const status = getDomainDnsStatusSummary(domain.dnsStatus, domain.verifiedAt)
  const isVerified = status.state === 'verified'
  const isFailure =
    status.state === 'provision_failed' || status.state === 'public_dns_failed'
  const Icon = isVerified ? CheckCircle : AlertCircle
  const colorClass = isVerified
    ? 'text-green-600'
    : isFailure
      ? 'text-red-600'
      : 'text-amber-600'

  return (
    <span className={`inline-flex items-center gap-1 text-xs ${colorClass}`}>
      <Icon className="h-3.5 w-3.5" />
      {status.label}
    </span>
  )
}

function normalizeDomainLabel(value?: string | null) {
  const trimmed = value?.trim()
  if (!trimmed) return null

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`

  try {
    return new URL(withProtocol).hostname.toLowerCase().replace(/\.+$/, '')
  } catch {
    return trimmed
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/\.+$/, '')
  }
}

function DeliverabilityChecks({ domain }: { domain: Domain }) {
  const dnsStatus = parseDomainDnsStatus(domain.dnsStatus)
  const forwardingTarget = normalizeDomainLabel(dnsStatus.urlForwarding?.target)
  const primaryDomain = domain.clientPrimaryDomain ?? forwardingTarget
  const isPrimaryDomain =
    primaryDomain &&
    normalizeDomainLabel(primaryDomain) === normalizeDomainLabel(domain.name)
  const forwardingRequired = Boolean(
    dnsStatus.urlForwarding?.required || (primaryDomain && !isPrimaryDomain),
  )
  const forwardingLabel = forwardingRequired
    ? dnsStatus.urlForwarding?.configured
      ? 'Forwarding ready'
      : 'Forwarding pending'
    : primaryDomain
      ? 'Primary domain'
      : 'Primary missing'
  const whoisLabel =
    domain.clientWhoisStatus === 'published'
      ? 'WHOIS published'
      : domain.clientWhoisStatus === 'private'
        ? 'WHOIS private'
        : domain.clientWhoisStatus === 'missing'
          ? 'WHOIS missing'
          : 'WHOIS unknown'
  const privacyLabel = domain.clientPrivacyPolicyUrl
    ? 'Privacy policy added'
    : 'Privacy policy missing'

  return (
    <div className="mt-1 space-y-0.5 text-[11px] leading-4 text-muted-foreground">
      <p>{forwardingLabel}</p>
      <p>{whoisLabel}</p>
      <p>{privacyLabel}</p>
    </div>
  )
}

function DomainRow({
  domain,
  selected,
  onSelect,
  onViewDns,
  onProvision,
  onDelete,
}: {
  domain: Domain
  selected: boolean
  onSelect: (id: string, selected: boolean) => void
  onViewDns: (domain: Domain) => void
  onProvision: (id: string) => void
  onDelete: (id: string) => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const serverLabel =
    domain.serverName ?? domain.serverHostname ?? domain.serverId
  const clientLabel = domain.clientName ?? '-'

  return (
    <tr className="border-b border-border transition-colors hover:bg-muted/50">
      <td className="w-10 px-4 py-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={(event) => onSelect(domain.id, event.target.checked)}
          aria-label={`Select ${domain.name}`}
          className="rounded border-border"
        />
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <Globe className="h-4 w-4 text-muted-foreground" />
          <Link
            href={`/dashboard/servers/${domain.serverId}`}
            className="font-medium text-foreground transition-colors hover:text-primary"
          >
            {domain.name}
          </Link>
        </div>
      </td>
      <td className="px-4 py-3">
        <Link
          href={`/dashboard/servers/${domain.serverId}`}
          className="text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          {serverLabel}
        </Link>
        {domain.serverHostname && domain.serverHostname !== serverLabel && (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {domain.serverHostname}
          </span>
        )}
      </td>
      <td className="px-4 py-3">
        <span className="text-sm text-muted-foreground">{clientLabel}</span>
      </td>
      <td className="px-4 py-3">
        <DnsStatusBadge domain={domain} />
        <DeliverabilityChecks domain={domain} />
      </td>
      <td className="px-4 py-3">
        <span className="text-sm text-muted-foreground">
          {domain.nameserverSummary || 'Platform defaults'}
        </span>
      </td>
      <td className="px-4 py-3">
        <span className="text-sm text-muted-foreground">
          {domain.inboxCount ?? 0}{' '}
          {(domain.inboxCount ?? 0) === 1 ? 'mailbox' : 'mailboxes'}
        </span>
      </td>
      <td className="px-4 py-3">
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            className="rounded-lg p-1 transition-colors hover:bg-muted"
          >
            <MoreVertical className="h-4 w-4 text-muted-foreground" />
          </button>
          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 z-20 mt-1 w-40 rounded-lg border border-border bg-card shadow-lg">
                <Link
                  href={`/dashboard/servers/${domain.serverId}`}
                  className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                >
                  <Globe className="h-4 w-4" />
                  View Server
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    onViewDns(domain)
                    setMenuOpen(false)
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                >
                  <Globe className="h-4 w-4" />
                  View DNS
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onProvision(domain.id)
                    setMenuOpen(false)
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted"
                >
                  <Wrench className="h-4 w-4" />
                  Repair DNS
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDelete(domain.id)
                    setMenuOpen(false)
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-sm text-destructive transition-colors hover:bg-destructive/10"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </button>
              </div>
            </>
          )}
        </div>
      </td>
    </tr>
  )
}

export default function DomainsPage() {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false)
  const [isPorkbunSyncOpen, setIsPorkbunSyncOpen] = useState(false)
  const [domainSearch, setDomainSearch] = useState('')
  const [serverFilterId, setServerFilterId] = useState<string | undefined>()
  const [serverFilterLabel, setServerFilterLabel] = useState('')
  const [serverFilterSearch, setServerFilterSearch] = useState('')
  const [clientFilterId, setClientFilterId] = useState<string | undefined>()
  const [clientFilterLabel, setClientFilterLabel] = useState('')
  const [clientFilterSearch, setClientFilterSearch] = useState('')
  const [assignClientId, setAssignClientId] = useState('')
  const [assignClientLabel, setAssignClientLabel] = useState('')
  const [assignClientSearch, setAssignClientSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedDnsDomain, setSelectedDnsDomain] = useState<Domain | null>(
    null,
  )

  const debouncedDomainSearch = useDebouncedValue(domainSearch.trim(), 300)
  const {
    data: domains,
    isLoading,
    isFetching,
  } = useDomains(serverFilterId, clientFilterId, {
    search: debouncedDomainSearch || undefined,
  })
  const { data: serverOptions, isLoading: isLoadingServers } = useServers(
    undefined,
    {
      search: serverFilterSearch,
      limit: 25,
    },
  )
  const { data: clientOptions, isLoading: isLoadingClients } = useClients(
    clientFilterSearch,
    25,
  )
  const { data: assignClientOptions, isLoading: isLoadingAssignClients } =
    useClients(assignClientSearch, 25)
  const deleteDomain = useDeleteDomain()
  const provisionDns = useProvisionDomainDns()
  const bulkDomainOperation = useBulkDomainOperation()

  const visibleDomainIds = useMemo(
    () => (domains ?? []).map((domain) => domain.id),
    [domains],
  )
  const selectedVisibleIds = useMemo(
    () => selectedIds.filter((id) => visibleDomainIds.includes(id)),
    [selectedIds, visibleDomainIds],
  )
  const allVisibleSelected =
    visibleDomainIds.length > 0 &&
    selectedVisibleIds.length === visibleDomainIds.length
  const filtersActive =
    Boolean(clientFilterId) ||
    Boolean(serverFilterId) ||
    Boolean(domainSearch.trim())

  const handleProvision = async (domainId: string) => {
    try {
      const result = await provisionDns.mutateAsync({
        domainId,
        updateRegistrarNameservers: true,
      })
      if (result.provisioning.success) {
        toast.success('DNS repaired')
        return
      }

      const failedStep = result.provisioning.steps.find((step) => !step.success)
      toast.warning(
        failedStep?.error
          ? `DNS repair finished with warnings: ${failedStep.error}`
          : 'DNS repair finished with warnings',
      )
    } catch {
      toast.error('Failed to repair DNS')
    }
  }

  const handleDelete = async (domainId: string) => {
    if (
      !confirm(
        'Are you sure you want to delete this domain? This will also delete all associated mailboxes.',
      )
    ) {
      return
    }

    try {
      await deleteDomain.mutateAsync(domainId)
      setSelectedIds((current) => current.filter((id) => id !== domainId))
      toast.success('Domain deleted successfully')
    } catch {
      toast.error('Failed to delete domain')
    }
  }

  const handleSelectOne = (id: string, selected: boolean) => {
    setSelectedIds((current) =>
      selected
        ? [...new Set([...current, id])]
        : current.filter((item) => item !== id),
    )
  }

  const handleSelectAll = (selected: boolean) => {
    setSelectedIds(selected ? visibleDomainIds : [])
  }

  const handleAssignClient = async () => {
    if (!assignClientId) {
      toast.error('Select a client profile first')
      return
    }

    try {
      const result = await bulkDomainOperation.mutateAsync({
        action: 'assign_client',
        domainIds: selectedVisibleIds,
        clientId: assignClientId,
      })
      toast.success(
        `Updated ${result.updated} domain${result.updated === 1 ? '' : 's'}`,
      )
      setSelectedIds([])
      setAssignClientId('')
      setAssignClientLabel('')
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to assign client',
      )
    }
  }

  const handleClearClient = async () => {
    try {
      const result = await bulkDomainOperation.mutateAsync({
        action: 'clear_client',
        domainIds: selectedVisibleIds,
      })
      toast.success(
        `Updated ${result.updated} domain${result.updated === 1 ? '' : 's'}`,
      )
      setSelectedIds([])
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to clear client',
      )
    }
  }

  const handleBulkDelete = async () => {
    if (
      !confirm(
        `Delete ${selectedVisibleIds.length} selected domains? This will also delete their associated mailboxes.`,
      )
    ) {
      return
    }

    try {
      const result = await bulkDomainOperation.mutateAsync({
        action: 'delete',
        domainIds: selectedVisibleIds,
      })
      toast.success(
        `Deleted ${result.updated} domain${result.updated === 1 ? '' : 's'}`,
      )
      setSelectedIds([])
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to delete domains',
      )
    }
  }

  const handleBulkProvision = async () => {
    let repaired = 0
    let warned = 0
    let failed = 0

    await runWithConcurrency(
      selectedVisibleIds,
      BULK_PROVISION_CONCURRENCY,
      async (domainId) => {
        try {
          const result = await provisionDns.mutateAsync({
            domainId,
            updateRegistrarNameservers: true,
          })
          if (result.provisioning.success) {
            repaired += 1
          } else {
            warned += 1
          }
        } catch {
          failed += 1
        }
      },
    )

    if (failed > 0) {
      toast.warning(
        `DNS repair finished: ${repaired} repaired, ${warned} warning${warned === 1 ? '' : 's'}, ${failed} failed`,
      )
      return
    }

    if (warned > 0) {
      toast.warning(
        `DNS repair finished with ${warned} warning${warned === 1 ? '' : 's'}`,
      )
      return
    }

    toast.success(
      `Repaired DNS for ${repaired} domain${repaired === 1 ? '' : 's'}`,
    )
  }

  const clearFilters = () => {
    setDomainSearch('')
    setServerFilterId(undefined)
    setServerFilterLabel('')
    setServerFilterSearch('')
    setClientFilterId(undefined)
    setClientFilterLabel('')
    setClientFilterSearch('')
    setSelectedIds([])
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 rounded bg-muted"></div>
          <div className="h-64 rounded-xl bg-muted"></div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
      <div className="space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
              Domains ({domains?.length ?? 0})
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              All domains added across servers, with server and client
              assignment.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPorkbunSyncOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 transition-colors hover:bg-muted/50"
            >
              <Cloud className="h-4 w-4" />
              Sync Porkbun
            </button>
            <button
              type="button"
              onClick={() => setIsBulkImportOpen(true)}
              className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <Upload className="h-4 w-4" />
              Import domains
            </button>
            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 transition-colors hover:bg-muted/50"
            >
              <Plus className="h-4 w-4" />
              Add one
            </button>
          </div>
        </div>

        <DomainRenewalsPanel />

        <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(220px,1fr)_240px_240px_auto]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={domainSearch}
              onChange={(event) => {
                setDomainSearch(event.target.value)
                setSelectedIds([])
              }}
              placeholder="Search domains, servers, or clients..."
              className="h-10 w-full rounded-md border border-border bg-background pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <SearchSelect
            value={serverFilterId}
            selectedLabel={serverFilterLabel}
            options={(serverOptions ?? []).map((server) => ({
              value: server.id,
              label: server.name,
              description: server.hostname,
            }))}
            onValueChange={(value, option) => {
              setServerFilterId(value)
              setServerFilterLabel(option?.label ?? '')
              setSelectedIds([])
            }}
            searchValue={serverFilterSearch}
            onSearchChange={setServerFilterSearch}
            placeholder="All servers"
            searchPlaceholder="Search servers..."
            emptyMessage="No servers found"
            allLabel="All servers"
            loading={isLoadingServers}
          />
          <SearchSelect
            value={clientFilterId}
            selectedLabel={clientFilterLabel}
            options={(clientOptions ?? []).map((client) => ({
              value: client.id,
              label: client.name,
              description: client.slug,
            }))}
            onValueChange={(value, option) => {
              setClientFilterId(value)
              setClientFilterLabel(option?.label ?? '')
              setSelectedIds([])
            }}
            searchValue={clientFilterSearch}
            onSearchChange={setClientFilterSearch}
            placeholder="All clients"
            searchPlaceholder="Search clients..."
            emptyMessage="No clients found"
            allLabel="All clients"
            loading={isLoadingClients}
          />
          <button
            type="button"
            onClick={clearFilters}
            disabled={!filtersActive}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" />
            Clear
          </button>
        </div>

        {selectedVisibleIds.length > 1 && (
          <div className="mb-4 flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-3 lg:flex-row lg:items-center lg:justify-between">
            <p className="text-sm font-medium text-foreground">
              {selectedVisibleIds.length} selected
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <SearchSelect
                value={assignClientId}
                selectedLabel={assignClientLabel}
                options={(assignClientOptions ?? []).map((client) => ({
                  value: client.id,
                  label: client.name,
                  description: client.slug,
                }))}
                onValueChange={(value, option) => {
                  setAssignClientId(value ?? '')
                  setAssignClientLabel(option?.label ?? '')
                }}
                searchValue={assignClientSearch}
                onSearchChange={setAssignClientSearch}
                placeholder="Select client profile"
                searchPlaceholder="Search clients..."
                emptyMessage="No clients found"
                loading={isLoadingAssignClients}
                className="sm:w-64"
              />
              <button
                type="button"
                onClick={handleAssignClient}
                disabled={!assignClientId || bulkDomainOperation.isPending}
                className="h-10 rounded-lg bg-primary px-4 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Assign client
              </button>
              <button
                type="button"
                onClick={handleClearClient}
                disabled={bulkDomainOperation.isPending}
                className="h-10 rounded-lg border border-border px-4 text-sm transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Clear client
              </button>
              <button
                type="button"
                onClick={handleBulkProvision}
                disabled={provisionDns.isPending}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Wrench className="h-4 w-4" />
                Repair DNS
              </button>
              <button
                type="button"
                onClick={handleBulkDelete}
                disabled={bulkDomainOperation.isPending}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-destructive/30 px-4 text-sm text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="h-10 px-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {!domains || domains.length === 0 ? (
          <div className="rounded-xl border border-border bg-card py-16 text-center">
            <Globe className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
            <h3 className="mb-2 text-lg font-semibold text-foreground">
              {filtersActive
                ? 'No domains match these filters'
                : 'No domains yet'}
            </h3>
            <p className="mb-6 text-muted-foreground">
              {filtersActive
                ? 'Clear the filters or import domains for the selected server and client.'
                : 'Import domains to start setting up mailboxes.'}
            </p>
            <button
              type="button"
              onClick={() => setIsBulkImportOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <Upload className="h-4 w-4" />
              Import domains
            </button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {isFetching && (
              <div className="border-b border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
                Refreshing domains...
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px]">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="w-10 px-4 py-3 text-left">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={(event) =>
                          handleSelectAll(event.target.checked)
                        }
                        aria-label="Select all visible domains"
                        className="rounded border-border"
                      />
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Domain
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Server
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Client
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Nameservers
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Mailboxes
                    </th>
                    <th className="w-10 px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {domains.map((domain) => (
                    <DomainRow
                      key={domain.id}
                      domain={domain}
                      selected={selectedIds.includes(domain.id)}
                      onSelect={handleSelectOne}
                      onViewDns={setSelectedDnsDomain}
                      onProvision={handleProvision}
                      onDelete={handleDelete}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <AddDomainModal
          key={`add-domain-${clientFilterId ?? 'none'}`}
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          clientId={clientFilterId}
        />

        <BulkImportDomainsModal
          key={`bulk-domains-${clientFilterId ?? 'none'}`}
          isOpen={isBulkImportOpen}
          onClose={() => setIsBulkImportOpen(false)}
          clientId={clientFilterId}
        />

        <PorkbunDomainSyncModal
          key={`porkbun-domains-${clientFilterId ?? 'none'}`}
          isOpen={isPorkbunSyncOpen}
          onClose={() => setIsPorkbunSyncOpen(false)}
          clientId={clientFilterId}
        />

        <DnsRecordsModal
          isOpen={!!selectedDnsDomain}
          onClose={() => setSelectedDnsDomain(null)}
          domain={selectedDnsDomain}
        />
      </div>
    </div>
  )
}
