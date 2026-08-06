'use client'

import { useMemo, useState } from 'react'
import {
  Plus,
  Server,
  Globe,
  Loader2,
  Mail,
  MoreVertical,
  Trash2,
  Settings,
  RefreshCw,
  Wrench,
} from 'lucide-react'
import {
  useServers,
  useDeleteServer,
  useTestServerConnection,
  useBootstrapServer,
  type Server as ServerType,
} from '@/hooks/api/useServers'
import { useDeprovisionMailServer } from '@/hooks/api/useInfrastructure'
import { useClients } from '@/hooks/api/useSettings'
import type { ServerLaunchProviderId } from '@shared/types'
import {
  connectionResultStatus,
  summarizeConnectionFailure,
} from '@/lib/server-diagnostics'
import { toast } from 'sonner'
import Link from 'next/link'
import AddServerModal from '@/components/servers/AddServerModal'
import LaunchServerMenu from '@/components/servers/LaunchServerMenu'
import LaunchServerModal from '@/components/servers/LaunchServerModal'
import ServerDeleteConfirmModal from '@/components/servers/ServerDeleteConfirmModal'
import { cn } from '@/lib/utils'

function StatusBadge({ status }: { status: string }) {
  const statusConfig: Record<string, { color: string; label: string }> = {
    connected: { color: 'bg-green-500/10 text-green-700', label: 'Connected' },
    disconnected: {
      color: 'bg-muted text-muted-foreground',
      label: 'Disconnected',
    },
    error: { color: 'bg-destructive/10 text-destructive', label: 'Error' },
    warning: { color: 'bg-amber-500/10 text-amber-700', label: 'Warning' },
    degraded: { color: 'bg-amber-500/10 text-amber-700', label: 'Warning' },
    checking: { color: 'bg-amber-500/10 text-amber-700', label: 'Checking...' },
  }

  const config = statusConfig[status] || statusConfig.disconnected

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${config.color}`}
    >
      {config.label}
    </span>
  )
}

function toCount(value: unknown): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value)
        : 0

  return Number.isFinite(parsed) ? parsed : 0
}

function parseServerSshConfig(value: ServerType['sshConfig']) {
  const raw =
    typeof value === 'string'
      ? (() => {
          try {
            return JSON.parse(value) as unknown
          } catch {
            return null
          }
        })()
      : value

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return raw as {
    ipv6Address?: string | null
    nameservers?: Array<{ host: string; ip?: string; ipv6?: string }>
  }
}

const MANAGED_CLOUD_PROVIDERS = new Set([
  'hetzner',
  'contabo',
  'vultr',
  'rarecloud',
  'ovhcloud',
])

const isManagedCloudProvider = (provider?: string | null) =>
  Boolean(provider && MANAGED_CLOUD_PROVIDERS.has(provider))

function ServerCard({
  server,
  clientName,
  selected,
  isRemovalPending,
  onSelect,
  onDelete,
  onTest,
  onBootstrap,
}: {
  server: ServerType
  clientName?: string
  selected: boolean
  isRemovalPending: boolean
  onSelect: (id: string, selected: boolean) => void
  onDelete: (server: ServerType) => void
  onTest: (id: string) => void
  onBootstrap: (id: string) => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const hasWarningStatus =
    server.status === 'warning' || server.status === 'degraded'
  const hasStatusMessage =
    (server.status === 'error' || hasWarningStatus) && server.errorMessage
  const sshConfig = parseServerSshConfig(server.sshConfig)
  const nameservers = sshConfig?.nameservers ?? []

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-card border border-border rounded-xl p-6 hover:shadow-md transition-shadow',
        selected && 'border-primary ring-2 ring-primary/20',
      )}
    >
      <div
        className={cn(
          'transition duration-200',
          isRemovalPending && 'pointer-events-none blur-[1px] opacity-55',
        )}
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <label
              className={cn(
                'mt-0.5 flex h-5 w-5 cursor-pointer items-center justify-center',
                isRemovalPending && 'cursor-not-allowed',
              )}
            >
              <input
                type="checkbox"
                checked={selected}
                disabled={isRemovalPending}
                onChange={(event) => onSelect(server.id, event.target.checked)}
                aria-label={`Select ${server.hostname}`}
                className="h-4 w-4 rounded border-border disabled:cursor-not-allowed disabled:opacity-60"
              />
            </label>
            <div className="p-2 bg-primary/10 rounded-lg">
              <Server className="h-5 w-5 text-primary" />
            </div>
            <div>
              <Link
                href={`/dashboard/servers/${server.id}`}
                className="font-semibold text-foreground hover:text-primary transition-colors"
              >
                {server.name}
              </Link>
              <p className="text-sm text-muted-foreground">
                {server.hostname}
              </p>
              {clientName && (
                <p className="text-xs text-muted-foreground mt-1">
                  Client: {clientName}
                </p>
              )}
            </div>
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen(!menuOpen)}
              disabled={isRemovalPending}
              className="p-1 hover:bg-muted rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              <MoreVertical className="h-4 w-4 text-muted-foreground" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 mt-1 w-40 bg-card border border-border rounded-lg shadow-lg z-10">
                <button
                  onClick={() => {
                    onTest(server.id)
                    setMenuOpen(false)
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                >
                  <RefreshCw className="h-4 w-4" />
                  Test Connection
                </button>
                <Link
                  href={`/dashboard/servers/${server.id}`}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                >
                  <Settings className="h-4 w-4" />
                  Configure
                </Link>
                <button
                  onClick={() => {
                    onBootstrap(server.id)
                    setMenuOpen(false)
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                >
                  <Wrench className="h-4 w-4" />
                  Bootstrap
                </button>
                <button
                  onClick={() => {
                    onDelete(server)
                    setMenuOpen(false)
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                  {isManagedCloudProvider(server.provider)
                    ? 'Deprovision'
                    : 'Delete'}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 mb-4">
          <StatusBadge status={server.status} />
          <span className="text-xs text-muted-foreground">
            IPv4: {server.ipAddress}
          </span>
        </div>

        {sshConfig?.ipv6Address || nameservers.length > 0 ? (
          <div className="mb-4 space-y-1 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            {sshConfig?.ipv6Address ? (
              <p className="truncate">IPv6: {sshConfig.ipv6Address}</p>
            ) : null}
            {nameservers.length > 0 ? (
              <p className="truncate">
                NS:{' '}
                {nameservers.map((nameserver) => nameserver.host).join(', ')}
              </p>
            ) : null}
          </div>
        ) : null}

        {hasStatusMessage && (
          <div
            className={`mb-4 rounded-lg border px-3 py-2 text-xs ${
              hasWarningStatus
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-destructive/20 bg-destructive/5 text-destructive'
            }`}
            title={server.errorMessage}
          >
            {server.errorMessage}
          </div>
        )}

        <div className="grid grid-cols-3 gap-4 pt-4 border-t border-border">
          <div className="text-center">
            <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
              <Globe className="h-3.5 w-3.5" />
            </div>
            <p className="text-lg font-semibold text-foreground">
              {toCount(server.domainCount)}
            </p>
            <p className="text-xs text-muted-foreground">Domains</p>
          </div>
          <div className="text-center">
            <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
              <Mail className="h-3.5 w-3.5" />
            </div>
            <p className="text-lg font-semibold text-foreground">
              {toCount(server.inboxCount)}
            </p>
            <p className="text-xs text-muted-foreground">Inboxes</p>
          </div>
          <div className="text-center">
            <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
              <Server className="h-3.5 w-3.5" />
            </div>
            <p className="text-lg font-semibold text-foreground">
              {toCount(server.ipCount)}
            </p>
            <p className="text-xs text-muted-foreground">IPs</p>
          </div>
        </div>
      </div>

      {isRemovalPending ? (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center bg-card/55 backdrop-blur-[1px]"
          aria-label={
            isManagedCloudProvider(server.provider)
              ? `Deprovisioning ${server.hostname}`
              : `Deleting ${server.hostname}`
          }
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-background/90 shadow-sm">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default function ServersPage() {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [launchProviderId, setLaunchProviderId] =
    useState<ServerLaunchProviderId | null>(null)
  const [clientFilter, setClientFilter] = useState('all')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [deleteTargets, setDeleteTargets] = useState<ServerType[]>([])
  const [removingServerIds, setRemovingServerIds] = useState<string[]>([])
  const selectedClientId = clientFilter === 'all' ? undefined : clientFilter
  const { data: servers, isLoading } = useServers(selectedClientId)
  const { data: clients } = useClients()
  const deleteServer = useDeleteServer()
  const deprovisionMailServer = useDeprovisionMailServer()
  const testConnection = useTestServerConnection()
  const bootstrapServer = useBootstrapServer()
  const clientMap = new Map(
    clients?.map((client) => [client.id, client.name]) ?? [],
  )
  const visibleServerIds = useMemo(
    () => (servers ?? []).map((server) => server.id),
    [servers],
  )
  const selectedVisibleIds = useMemo(
    () => selectedIds.filter((id) => visibleServerIds.includes(id)),
    [selectedIds, visibleServerIds],
  )
  const selectedServers = useMemo(
    () =>
      (servers ?? []).filter((server) =>
        selectedVisibleIds.includes(server.id),
      ),
    [servers, selectedVisibleIds],
  )
  const allVisibleSelected =
    visibleServerIds.length > 0 &&
    selectedVisibleIds.length === visibleServerIds.length
  const handleSelectOne = (id: string, selected: boolean) => {
    if (removingServerIds.includes(id)) return
    setSelectedIds((current) =>
      selected
        ? [...new Set([...current, id])]
        : current.filter((item) => item !== id),
    )
  }

  const handleSelectAll = (selected: boolean) => {
    setSelectedIds(
      selected
        ? visibleServerIds.filter((id) => !removingServerIds.includes(id))
        : [],
    )
  }

  const openDeleteModal = (targets: ServerType[]) => {
    setDeleteTargets(targets)
  }

  const handleDeleteConfirmed = async (targets: ServerType[]) => {
    const targetIds = targets.map((server) => server.id)
    let successCount = 0
    const failed: Array<{ id: string; message: string }> = []

    setDeleteTargets([])
    setSelectedIds((current) =>
      current.filter((id) => !targetIds.includes(id)),
    )
    setRemovingServerIds((current) => [...new Set([...current, ...targetIds])])

    for (const server of targets) {
      try {
        if (isManagedCloudProvider(server.provider)) {
          const result = await deprovisionMailServer.mutateAsync({
            serverId: server.id,
            acknowledgeNoRefund:
              server.provider === 'contabo' ? true : undefined,
          })
          if ('error' in result) {
            failed.push({
              id: server.id,
              message: `${server.hostname}: ${result.error}`,
            })
            continue
          }
        } else {
          await deleteServer.mutateAsync(server.id)
        }
        successCount += 1
      } catch (error) {
        failed.push({
          id: server.id,
          message: `${server.hostname}: ${
            error instanceof Error ? error.message : 'Failed to delete server'
          }`,
        })
      }
    }

    setRemovingServerIds((current) =>
      current.filter((id) => !targetIds.includes(id)),
    )
    setSelectedIds(failed.map((item) => item.id))

    if (successCount > 0) {
      toast.success(
        `${successCount} server${successCount === 1 ? '' : 's'} removed`,
      )
    }
    if (failed.length > 0) {
      toast.error(failed[0]?.message || 'Some servers could not be removed')
    }
  }

  const handleTest = async (serverId: string) => {
    try {
      const result = await testConnection.mutateAsync(serverId)
      if (result.connected) {
        toast.success(`Connection successful! (${result.responseTime}ms)`)
      } else if (connectionResultStatus(result) === 'warning') {
        toast.warning(`SMTP warning: ${summarizeConnectionFailure(result)}`)
      } else {
        toast.error(`Connection failed: ${summarizeConnectionFailure(result)}`)
      }
    } catch {
      toast.error('Failed to test connection')
    }
  }

  const handleBootstrap = async (serverId: string) => {
    if (
      !confirm(
        'Bootstrap this VPS for mailbox provisioning? This installs and configures Postfix, Dovecot, OpenDKIM, PowerDNS, firewall rules, platform DNS, and Hetzner PTR when credentials are configured.',
      )
    ) {
      return
    }

    try {
      const result = await bootstrapServer.mutateAsync(serverId)
      const failedStep = result.steps.find((step) => !step.success)
      if (result.success) {
        if (failedStep) {
          toast.warning(
            failedStep.error
              ? `Server is provisioning-ready, but needs attention: ${failedStep.error}`
              : 'Server is provisioning-ready, but DNS/PTR needs attention',
          )
        } else {
          toast.success('Server bootstrapped and provisioning checks passed')
        }
        return
      }

      toast.warning(
        failedStep?.error
          ? `Bootstrap finished with warnings: ${failedStep.error}`
          : 'Bootstrap finished with warnings',
      )
    } catch {
      toast.error('Failed to bootstrap server')
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 bg-muted rounded"></div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-48 bg-muted rounded-xl"></div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
              Servers
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">
              Manage your SMTP servers, domains, and inboxes
            </p>
          </div>
          <div className="flex items-center gap-3">
            <select
              value={clientFilter}
              onChange={(event) => setClientFilter(event.target.value)}
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="all">All clients</option>
              {clients?.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
            <LaunchServerMenu onLaunch={setLaunchProviderId} />
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Server
            </button>
          </div>
        </div>

        {servers && servers.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={(event) => handleSelectAll(event.target.checked)}
                aria-label="Select all visible servers"
                className="h-4 w-4 rounded border-border"
              />
              Select all visible
            </label>
            {selectedVisibleIds.length > 0 ? (
              <span className="text-sm text-muted-foreground">
                {selectedVisibleIds.length} selected
              </span>
            ) : (
              <span className="text-sm text-muted-foreground">
                Select servers to enable guarded delete/deprovision actions
              </span>
            )}
          </div>
        ) : null}

        {!servers || servers.length === 0 ? (
          <div className="text-center py-16 bg-card border border-border rounded-xl">
            <Server className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">
              {selectedClientId
                ? 'No servers for this client'
                : 'No servers yet'}
            </h3>
            <p className="text-muted-foreground mb-6">
              {selectedClientId
                ? 'Try a different client filter or add a new server for this client.'
                : 'Add your first SMTP server to start sending emails'}
            </p>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Server
            </button>
            <LaunchServerMenu className="ml-3" onLaunch={setLaunchProviderId} />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {servers.map((server) => (
              <ServerCard
                key={server.id}
                server={server}
                clientName={
                  server.clientId ? clientMap.get(server.clientId) : undefined
                }
                selected={selectedIds.includes(server.id)}
                isRemovalPending={removingServerIds.includes(server.id)}
                onSelect={handleSelectOne}
                onDelete={(target) => openDeleteModal([target])}
                onTest={handleTest}
                onBootstrap={handleBootstrap}
              />
            ))}
          </div>
        )}

        {selectedServers.length > 0 ? (
          <div className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-4 rounded-2xl border border-border bg-card px-5 py-3 shadow-xl">
            <span className="text-sm font-medium text-foreground">
              {selectedServers.length} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Clear
            </button>
            <div className="h-6 w-px bg-border" />
            <button
              type="button"
              onClick={() => openDeleteModal(selectedServers)}
              className="inline-flex items-center gap-2 text-sm font-medium text-destructive transition-colors hover:text-destructive/80"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
          </div>
        ) : null}

        <AddServerModal
          key={`add-server-${selectedClientId ?? 'none'}`}
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          clientId={selectedClientId}
        />
        {launchProviderId ? (
          <LaunchServerModal
            key={`launch-${launchProviderId}-${selectedClientId ?? 'none'}`}
            isOpen={Boolean(launchProviderId)}
            onClose={() => setLaunchProviderId(null)}
            providerId={launchProviderId}
            clientId={selectedClientId}
          />
        ) : null}
        <ServerDeleteConfirmModal
          isOpen={deleteTargets.length > 0}
          onClose={() => setDeleteTargets([])}
          servers={deleteTargets}
          isPending={false}
          onConfirm={handleDeleteConfirmed}
        />
      </div>
    </div>
  )
}
