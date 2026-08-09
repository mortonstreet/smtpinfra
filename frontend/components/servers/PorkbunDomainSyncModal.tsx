'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  Globe,
  RefreshCw,
  Search,
  ShieldAlert,
  UploadCloud,
} from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { useClients } from '@/hooks/api/useSettings'
import {
  useBulkImportDomains,
  useServers,
  type BulkDomainImportSummary,
} from '@/hooks/api/useServers'
import {
  usePorkbunDomains,
  type PorkbunSyncedDomain,
} from '@/hooks/api/useInfrastructure'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

interface PorkbunDomainSyncModalProps {
  isOpen: boolean
  onClose: () => void
  serverId?: string
  clientId?: string
}

function useDebouncedValue<T>(value: T, delay: number) {
  const [debouncedValue, setDebouncedValue] = useState(value)

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedValue(value), delay)
    return () => window.clearTimeout(timeout)
  }, [value, delay])

  return debouncedValue
}

function formatDate(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function selectableDomain(domain: PorkbunSyncedDomain) {
  return !domain.imported && domain.apiAccess !== false
}

function statusPill(domain: PorkbunSyncedDomain) {
  if (domain.imported) {
    return {
      label: 'Imported',
      className: 'bg-muted text-muted-foreground',
    }
  }

  if (domain.apiAccess === false) {
    return {
      label: 'API off',
      className: 'bg-amber-50 text-amber-700',
    }
  }

  return {
    label: 'Available',
    className: 'bg-green-50 text-green-700',
  }
}

function PorkbunDomainRow({
  domain,
  selected,
  onToggle,
}: {
  domain: PorkbunSyncedDomain
  selected: boolean
  onToggle: (domain: string, selected: boolean) => void
}) {
  const disabled = !selectableDomain(domain)
  const pill = statusPill(domain)
  const expiry = formatDate(domain.expireDate)

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onToggle(domain.domain, !selected)}
      className={cn(
        'grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors',
        selected && 'border-primary bg-primary/5',
        disabled
          ? 'cursor-not-allowed opacity-60'
          : 'hover:border-primary/50 hover:bg-muted/40',
      )}
    >
      <span
        className={cn(
          'flex h-5 w-5 items-center justify-center rounded border border-border',
          selected && 'border-primary bg-primary text-primary-foreground',
        )}
      >
        {selected && <Check className="h-3.5 w-3.5" />}
      </span>
      <span className="min-w-0">
        <span className="flex min-w-0 items-center gap-2">
          <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium text-foreground">
            {domain.domain}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {domain.imported
            ? `On ${domain.serverName ?? domain.serverHostname ?? 'existing server'}`
            : expiry
              ? `Expires ${expiry}`
              : domain.status || 'Registrar domain'}
        </span>
      </span>
      <span className={cn('rounded-full px-2 py-0.5 text-xs', pill.className)}>
        {pill.label}
      </span>
    </button>
  )
}

export default function PorkbunDomainSyncModal({
  isOpen,
  onClose,
  serverId,
  clientId,
}: PorkbunDomainSyncModalProps) {
  const [domainSearch, setDomainSearch] = useState('')
  const [selectedDomains, setSelectedDomains] = useState<string[]>([])
  const [selectedServerId, setSelectedServerId] = useState(serverId ?? '')
  const [selectedServerLabel, setSelectedServerLabel] = useState('')
  const [selectedClientId, setSelectedClientId] = useState(clientId ?? '')
  const [selectedClientLabel, setSelectedClientLabel] = useState('')
  const [serverSearch, setServerSearch] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [primaryDomain, setPrimaryDomain] = useState('')
  const [lastResult, setLastResult] = useState<BulkDomainImportSummary | null>(
    null,
  )

  const debouncedSearch = useDebouncedValue(domainSearch.trim(), 300)
  const {
    data: porkbunDomains,
    error: porkbunError,
    isFetching: porkbunFetching,
    isLoading: porkbunLoading,
    refetch,
  } = usePorkbunDomains(
    {
      search: debouncedSearch || undefined,
      limit: 500,
    },
    isOpen,
  )
  const { data: servers, isLoading: serversLoading } = useServers(undefined, {
    search: serverSearch,
    limit: 25,
  })
  const { data: clients, isLoading: clientsLoading } = useClients(
    clientSearch,
    25,
  )
  const importDomains = useBulkImportDomains()

  const availableDomains = useMemo(
    () => (porkbunDomains ?? []).filter(selectableDomain),
    [porkbunDomains],
  )
  const selectedVisibleDomains = useMemo(() => {
    const visible = new Set(availableDomains.map((domain) => domain.domain))
    return selectedDomains.filter((domain) => visible.has(domain))
  }, [availableDomains, selectedDomains])
  const allVisibleSelected =
    availableDomains.length > 0 &&
    selectedVisibleDomains.length === availableDomains.length
  const canSubmit = Boolean(
    selectedDomains.length > 0 && (serverId || selectedServerId),
  )

  const handleClose = () => {
    setDomainSearch('')
    setSelectedDomains([])
    setSelectedServerId(serverId ?? '')
    setSelectedServerLabel('')
    setSelectedClientId(clientId ?? '')
    setSelectedClientLabel('')
    setServerSearch('')
    setClientSearch('')
    setPrimaryDomain('')
    setLastResult(null)
    onClose()
  }

  const toggleDomain = (domain: string, selected: boolean) => {
    setSelectedDomains((current) =>
      selected
        ? [...new Set([...current, domain])]
        : current.filter((item) => item !== domain),
    )
  }

  const toggleAllVisible = () => {
    setSelectedDomains((current) => {
      const visible = new Set(availableDomains.map((domain) => domain.domain))
      if (allVisibleSelected) {
        return current.filter((domain) => !visible.has(domain))
      }

      return [...new Set([...current, ...visible])]
    })
  }

  const handleImport = async () => {
    try {
      const result = await importDomains.mutateAsync({
        csvContent: selectedDomains.join('\n'),
        serverId: (serverId ?? selectedServerId) || undefined,
        clientId: selectedClientId || undefined,
        ...(primaryDomain.trim()
          ? { primaryDomain: primaryDomain.trim() }
          : {}),
        skipExisting: true,
        waitForProvisioning: false,
        autoCreateInboxes: false,
        updateRegistrarNameservers: true,
      })

      setLastResult(result)
      const processed = result.created + result.createdWithErrors
      toast.success(
        `Queued ${processed} Porkbun domain${processed === 1 ? '' : 's'} for provisioning`,
      )
      setSelectedDomains([])
      await refetch()
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Failed to import Porkbun domains',
      )
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Porkbun domain sync"
      subtitle="Select registrar domains, choose the target mail server, then queue DNS provisioning."
      className="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          {!serverId && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">
                Target server
              </label>
              <SearchSelect
                value={selectedServerId}
                selectedLabel={selectedServerLabel}
                options={(servers ?? []).map((server) => ({
                  value: server.id,
                  label: server.name,
                  description: server.hostname,
                }))}
                onValueChange={(value, option) => {
                  setSelectedServerId(value ?? '')
                  setSelectedServerLabel(option?.label ?? '')
                }}
                searchValue={serverSearch}
                onSearchChange={setServerSearch}
                placeholder="Select a server..."
                searchPlaceholder="Search servers..."
                emptyMessage="No servers found"
                loading={serversLoading}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">
              Client profile
            </label>
            <SearchSelect
              value={selectedClientId}
              selectedLabel={selectedClientLabel}
              options={(clients ?? []).map((client) => ({
                value: client.id,
                label: client.name,
                description: client.slug,
              }))}
              onValueChange={(value, option) => {
                setSelectedClientId(value ?? '')
                setSelectedClientLabel(option?.label ?? '')
              }}
              searchValue={clientSearch}
              onSearchChange={setClientSearch}
              placeholder="Inherit from server"
              searchPlaceholder="Search clients..."
              emptyMessage="No clients found"
              allLabel="Inherit from server"
              loading={clientsLoading}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">
            Primary domain for forwarding
          </label>
          <input
            value={primaryDomain}
            onChange={(event) => setPrimaryDomain(event.target.value)}
            placeholder="mortonstreet.ai"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </div>

        <div className="rounded-xl border border-border">
          <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={domainSearch}
                onChange={(event) => setDomainSearch(event.target.value)}
                placeholder="Search Porkbun domains..."
                className="h-10 w-full rounded-md border border-border bg-background pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={toggleAllVisible}
                disabled={availableDomains.length === 0}
              >
                {allVisibleSelected ? 'Clear visible' : 'Select visible'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => refetch()}
                disabled={porkbunFetching}
                title="Refresh Porkbun domains"
              >
                <RefreshCw
                  className={cn('h-4 w-4', porkbunFetching && 'animate-spin')}
                />
              </Button>
            </div>
          </div>

          <div className="max-h-[22rem] overflow-y-auto p-3">
            {porkbunError ? (
              <div className="flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
                <ShieldAlert className="mt-0.5 h-4 w-4" />
                <span>
                  {porkbunError instanceof Error
                    ? porkbunError.message
                    : 'Failed to load Porkbun domains'}
                </span>
              </div>
            ) : porkbunLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, index) => (
                  <div
                    key={index}
                    className="h-16 animate-pulse rounded-lg bg-muted"
                  />
                ))}
              </div>
            ) : !porkbunDomains || porkbunDomains.length === 0 ? (
              <div className="py-10 text-center">
                <Globe className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
                <p className="font-medium text-foreground">
                  No Porkbun domains found
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Check the search term or Porkbun API key domain access.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {porkbunDomains.map((domain) => (
                  <PorkbunDomainRow
                    key={domain.domain}
                    domain={domain}
                    selected={selectedDomains.includes(domain.domain)}
                    onToggle={toggleDomain}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {lastResult && (
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
            Last sync: {lastResult.created} queued,{' '}
            {lastResult.createdWithErrors} queued with warnings,{' '}
            {lastResult.skipped} skipped, {lastResult.failed} failed.
          </div>
        )}

        <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {selectedDomains.length} selected
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={handleClose}>
              Close
            </Button>
            <Button
              type="button"
              onClick={handleImport}
              disabled={!canSubmit || importDomains.isPending}
            >
              <UploadCloud className="h-4 w-4" />
              {importDomains.isPending ? 'Queueing...' : 'Provision selected'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
