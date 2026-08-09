'use client'

import { useMemo, useState } from 'react'
import {
  Plus,
  Mail,
  Download,
  Search,
  Filter,
  Upload,
  Loader2,
} from 'lucide-react'
import {
  useMailboxes,
  useMailboxesStats,
  useToggleWarmup,
  useConfigureWarmup,
  useBulkMailboxOperation,
  useDeleteMailbox,
  useTestMailboxConnection,
  useSendInboxEmail,
  useRefreshMailboxesSmartleadData,
  useExportSmartleadCsv,
  type MailboxWithStats,
} from '@/hooks/api/useMailboxes'
import { useDomain } from '@/hooks/api/useServers'
import { useClients } from '@/hooks/api/useSettings'
import { toast } from 'sonner'
import {
  MailboxesTable,
  BulkActionsBar,
  BulkRegisterSmartleadModal,
  SmartleadSyncPanel,
  WarmupConfigModal,
  SendEmailModal,
  InboxImapModal,
  type MailboxRowData,
} from '@/components/mailboxes'
import AddInboxModal from '@/components/servers/AddInboxModal'
import BulkImportInboxesModal from '@/components/servers/BulkImportInboxesModal'
import DnsRecordsModal from '@/components/servers/DnsRecordsModal'

function StatsCard({
  label,
  value,
  subtext,
}: {
  label: string
  value: string | number
  subtext?: string
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold text-foreground">{value}</p>
      {subtext && (
        <p className="text-xs text-muted-foreground mt-1">{subtext}</p>
      )}
    </div>
  )
}

export default function MailboxesPage() {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false)
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false)
  const [isSmartleadModalOpen, setIsSmartleadModalOpen] = useState(false)
  const [configMailbox, setConfigMailbox] = useState<MailboxWithStats | null>(
    null,
  )
  const [isSendEmailModalOpen, setIsSendEmailModalOpen] = useState(false)
  const [sendEmailMailbox, setSendEmailMailbox] =
    useState<MailboxWithStats | null>(null)
  const [isImapModalOpen, setIsImapModalOpen] = useState(false)
  const [imapMailbox, setImapMailbox] = useState<MailboxWithStats | null>(null)
  const [dnsMailbox, setDnsMailbox] = useState<MailboxWithStats | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [smartleadSelectedIds, setSmartleadSelectedIds] = useState<string[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [warmupFilter, setWarmupFilter] = useState<string>('all')
  const [clientFilter, setClientFilter] = useState<string>('all')
  const [serverFilter, setServerFilter] = useState<string>('all')
  const [bulkActionPending, setBulkActionPending] = useState<string | null>(
    null,
  )
  const selectedClientId = clientFilter === 'all' ? undefined : clientFilter
  const selectedServerId = serverFilter === 'all' ? undefined : serverFilter

  const { data: mailboxes, isLoading } = useMailboxes(selectedClientId)
  const { data: stats } = useMailboxesStats(selectedClientId)
  const { data: dnsDomain, isLoading: isDnsDomainLoading } = useDomain(
    dnsMailbox?.domainId,
  )
  const { data: clients } = useClients()
  const toggleWarmup = useToggleWarmup()
  const configureWarmup = useConfigureWarmup()
  const bulkOperation = useBulkMailboxOperation()
  const deleteMailbox = useDeleteMailbox()
  const testConnection = useTestMailboxConnection()
  const sendInboxEmail = useSendInboxEmail()
  const refreshSmartleadData = useRefreshMailboxesSmartleadData()
  const exportSmartleadCsv = useExportSmartleadCsv()

  const serverOptions = useMemo(() => {
    if (!mailboxes) return []

    return Array.from(
      new Map(
        mailboxes
          .filter((mailbox) => mailbox.serverId && mailbox.serverName)
          .map((mailbox) => [
            mailbox.serverId,
            {
              id: mailbox.serverId,
              name: mailbox.serverName ?? mailbox.serverId,
            },
          ]),
      ).values(),
    ).sort((a, b) => a.name.localeCompare(b.name))
  }, [mailboxes])

  // Filter mailboxes
  const filteredMailboxes = useMemo(() => {
    if (!mailboxes) return []

    return mailboxes.filter((m) => {
      // Search filter
      if (searchQuery) {
        const query = searchQuery.toLowerCase()
        if (
          !m.email.toLowerCase().includes(query) &&
          !m.displayName.toLowerCase().includes(query) &&
          !m.serverName?.toLowerCase().includes(query) &&
          !m.domainName?.toLowerCase().includes(query) &&
          !m.clientName?.toLowerCase().includes(query)
        ) {
          return false
        }
      }

      // Status filter
      if (statusFilter !== 'all' && m.status !== statusFilter) {
        return false
      }

      // Warmup filter
      if (warmupFilter === 'enabled' && !m.warmupEnabled) return false
      if (warmupFilter === 'disabled' && m.warmupEnabled) return false
      if (warmupFilter === 'issues' && !m.hasIssue) return false
      if (serverFilter !== 'all' && m.serverId !== serverFilter) return false

      return true
    })
  }, [mailboxes, searchQuery, statusFilter, warmupFilter, serverFilter])

  // Convert to table row data
  const tableData: MailboxRowData[] = useMemo(() => {
    return filteredMailboxes.map((m) => ({
      id: m.id,
      email: m.email,
      displayName: m.displayName,
      serverId: m.serverId,
      domainId: m.domainId,
      serverName: m.serverName,
      domainName: m.domainName,
      clientName: m.clientName,
      status: m.status,
      dailySent: m.dailySent,
      dailyLimit: m.dailyLimit,
      warmupEnabled: m.warmupEnabled,
      warmupReputation: m.warmupReputation,
      hasIssue: m.hasIssue,
      issueSeverity: m.issueSeverity,
      issueMessage: m.issueMessage,
      smartleadSyncStatus: m.smartleadSyncStatus,
      smartleadLastSyncedAt: m.smartleadLastSyncedAt,
      smartleadSyncError: m.smartleadSyncError,
      smartleadCampaignCount: m.smartleadCampaignCount,
      smartleadSmtpSuccess: m.smartleadSmtpSuccess,
      smartleadImapSuccess: m.smartleadImapSuccess,
    }))
  }, [filteredMailboxes])
  const visibleSelectedIds = useMemo(
    () =>
      selectedIds.filter((id) =>
        tableData.some((mailbox) => mailbox.id === id),
      ),
    [selectedIds, tableData],
  )
  const smartleadExportIds = useMemo(
    () =>
      visibleSelectedIds.length > 0
        ? visibleSelectedIds
        : filteredMailboxes.map((mailbox) => mailbox.id),
    [filteredMailboxes, visibleSelectedIds],
  )
  const smartleadExportScopeLabel =
    visibleSelectedIds.length > 0
      ? `${visibleSelectedIds.length} selected inbox${visibleSelectedIds.length === 1 ? '' : 'es'}`
      : `${smartleadExportIds.length} filtered inbox${smartleadExportIds.length === 1 ? '' : 'es'}`

  const handleSelectAll = (selected: boolean) => {
    if (selected) {
      setSelectedIds(tableData.map((m) => m.id))
    } else {
      setSelectedIds([])
    }
  }

  const handleSelectOne = (id: string, selected: boolean) => {
    if (selected) {
      setSelectedIds([...selectedIds, id])
    } else {
      setSelectedIds(selectedIds.filter((i) => i !== id))
    }
  }

  const handleToggleWarmup = async (id: string, enabled: boolean) => {
    try {
      await toggleWarmup.mutateAsync({ inboxId: id, enabled })
      toast.success(`Warmup ${enabled ? 'enabled' : 'disabled'}`)
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to update warmup status'
      toast.error(msg)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this mailbox?')) return
    try {
      await deleteMailbox.mutateAsync(id)
      toast.success('Mailbox deleted successfully')
      setSelectedIds(selectedIds.filter((i) => i !== id))
    } catch {
      toast.error('Failed to delete mailbox')
    }
  }

  const handleConfigure = (id: string) => {
    const mailbox = mailboxes?.find((m) => m.id === id)
    if (mailbox) {
      setConfigMailbox(mailbox)
      setIsConfigModalOpen(true)
    }
  }

  const handleConfigureImap = (id: string) => {
    const mailbox = mailboxes?.find((m) => m.id === id)
    if (mailbox) {
      setImapMailbox(mailbox)
      setIsImapModalOpen(true)
    }
  }

  const handleSendEmail = (id: string) => {
    const mailbox = mailboxes?.find((m) => m.id === id)
    if (mailbox) {
      setSendEmailMailbox(mailbox)
      setIsSendEmailModalOpen(true)
    }
  }

  const handleViewDns = (id: string) => {
    const mailbox = mailboxes?.find((m) => m.id === id)
    if (mailbox) {
      setDnsMailbox(mailbox)
    }
  }

  const handleOpenSmartleadModal = () => {
    if (visibleSelectedIds.length === 0) {
      toast.error('Select at least one inbox to push to Smartlead')
      return
    }

    setSmartleadSelectedIds(visibleSelectedIds)
    setIsSmartleadModalOpen(true)
  }

  const handleRefreshSmartleadData = async () => {
    try {
      const result = await refreshSmartleadData.mutateAsync({
        clientId: selectedClientId,
      })

      if (result.queuedCount === 0) {
        toast.info('No inboxes available for Smartlead refresh')
        return
      }

      toast.success(`Refreshing ${result.queuedCount} inboxes from Smartlead`)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Failed to start Smartlead inbox refresh',
      )
    }
  }

  const handleSendEmailSubmit = async (data: {
    to: string
    subject: string
    body: string
  }) => {
    if (!sendEmailMailbox) return
    try {
      const result = await sendInboxEmail.mutateAsync({
        inboxId: sendEmailMailbox.id,
        ...data,
      })
      if (result.uniboxError) {
        toast.warning(
          'Email sent, but it could not be saved to Unibox. Run database migrations if this keeps happening.',
        )
      } else {
        toast.success(`Email sent to ${data.to}`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send email')
      throw err
    }
  }

  const handleTestConnection = async (id: string) => {
    try {
      const result = await testConnection.mutateAsync(id)
      if (result.smtp.success && result.imap.success) {
        toast.success('Connection test successful!')
      } else if (result.smtp.success) {
        toast.warning('SMTP connected, but IMAP failed')
      } else if (result.imap.success) {
        toast.warning('IMAP connected, but SMTP failed')
      } else {
        toast.error('Connection test failed')
      }
    } catch {
      toast.error('Failed to test connection')
    }
  }

  const handleBulkEnableWarmup = async () => {
    try {
      await bulkOperation.mutateAsync({
        action: 'enable_warmup',
        inboxIds: visibleSelectedIds,
      })
      toast.success(
        `Warmup enabled for ${visibleSelectedIds.length} mailbox(es)`,
      )
      setSelectedIds([])
    } catch {
      toast.error('Failed to enable warmup')
    }
  }

  const handleBulkDisableWarmup = async () => {
    try {
      await bulkOperation.mutateAsync({
        action: 'disable_warmup',
        inboxIds: visibleSelectedIds,
      })
      toast.success(
        `Warmup disabled for ${visibleSelectedIds.length} mailbox(es)`,
      )
      setSelectedIds([])
    } catch {
      toast.error('Failed to disable warmup')
    }
  }

  const handleBulkDelete = async () => {
    if (
      !confirm(
        `Are you sure you want to delete ${visibleSelectedIds.length} mailbox(es)?`,
      )
    )
      return
    try {
      await bulkOperation.mutateAsync({
        action: 'delete',
        inboxIds: visibleSelectedIds,
      })
      toast.success(`${visibleSelectedIds.length} mailbox(es) deleted`)
      setSelectedIds([])
    } catch {
      toast.error('Failed to delete mailboxes')
    }
  }

  const handleBulkPause = async () => {
    try {
      await bulkOperation.mutateAsync({
        action: 'pause',
        inboxIds: visibleSelectedIds,
      })
      toast.success(`Paused ${visibleSelectedIds.length} mailbox(es)`)
      setSelectedIds([])
    } catch {
      toast.error('Failed to pause mailboxes')
    }
  }

  const handleBulkResume = async () => {
    try {
      await bulkOperation.mutateAsync({
        action: 'resume',
        inboxIds: visibleSelectedIds,
      })
      toast.success(`Resumed ${visibleSelectedIds.length} mailbox(es)`)
      setSelectedIds([])
    } catch {
      toast.error('Failed to resume mailboxes')
    }
  }

  const handleBulkRepairConnection = async () => {
    if (visibleSelectedIds.length === 0) {
      toast.error('Select inboxes to repair')
      return
    }

    setBulkActionPending('repair_connection')
    try {
      const result = await bulkOperation.mutateAsync({
        action: 'repair_connection',
        inboxIds: visibleSelectedIds,
      })
      const failures = result.failed ?? []

      if (failures.length > 0) {
        const firstFailure = failures[0]
        toast.error(
          `SMTP/IMAP repair checked ${result.affected} inbox(es); ${failures.length} still failing. ${
            firstFailure.email ? `${firstFailure.email}: ` : ''
          }${firstFailure.error}`,
        )
        return
      }

      toast.success(
        `SMTP/IMAP ready for ${result.affected} selected mailbox(es)`,
      )
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to repair SMTP/IMAP',
      )
    } finally {
      setBulkActionPending(null)
    }
  }

  const handleSaveWarmupConfig = async (
    config: Parameters<typeof configureWarmup.mutateAsync>[0]['data'],
  ) => {
    if (!configMailbox) return
    // First save the config JSON (settings, provider, params)
    await configureWarmup.mutateAsync({
      inboxId: configMailbox.id,
      data: config,
    })

    // If the enabled state changed, or provider is smartlead (which needs Smartlead API call),
    // also call toggleWarmup so the backend talks to Smartlead
    const wasEnabled = configMailbox.warmupConfig?.enabled ?? false
    const isNowEnabled = config.enabled ?? wasEnabled
    const provider =
      config.provider ?? configMailbox.warmupConfig?.provider ?? 'seed_pool'

    if (provider === 'smartlead' || isNowEnabled !== wasEnabled) {
      await toggleWarmup.mutateAsync({
        inboxId: configMailbox.id,
        enabled: isNowEnabled,
      })
    }

    toast.success('Warmup configuration saved')
  }

  const handleExportSmartleadCsv = async () => {
    if (smartleadExportIds.length === 0) {
      toast.error('No inboxes available to export')
      return
    }

    try {
      const result = await exportSmartleadCsv.mutateAsync({
        inboxIds: smartleadExportIds,
      })
      if (result.skipped.length > 0) {
        toast.warning(
          `Exported ${result.exportedCount} inbox${result.exportedCount === 1 ? '' : 'es'}; skipped ${result.skipped.length}`,
        )
      } else {
        toast.success(
          `Exported Smartlead CSV for ${result.exportedCount} inbox${result.exportedCount === 1 ? '' : 'es'}`,
        )
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Failed to export Smartlead CSV',
      )
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 bg-muted rounded"></div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 bg-muted rounded-lg"></div>
            ))}
          </div>
          <div className="h-96 bg-muted rounded-xl"></div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
              Inboxes
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Create and manage inboxes after domains are delegated and
              DNS-ready
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsBulkImportOpen(true)}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
            >
              <Upload className="h-4 w-4" />
              Import inboxes
            </button>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2 border border-border rounded-lg hover:bg-muted/50 transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add one
            </button>
            <button
              onClick={handleExportSmartleadCsv}
              disabled={
                smartleadExportIds.length === 0 || exportSmartleadCsv.isPending
              }
              title={
                visibleSelectedIds.length > 0
                  ? `Export ${visibleSelectedIds.length} selected inboxes in Smartlead CSV format`
                  : `Export ${smartleadExportIds.length} filtered inboxes in Smartlead CSV format`
              }
              className="flex items-center gap-2 px-4 py-2 border border-border rounded-lg hover:bg-muted/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {exportSmartleadCsv.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {exportSmartleadCsv.isPending
                ? 'Checking SMTP/IMAP...'
                : visibleSelectedIds.length > 0
                  ? 'Export Selected CSV'
                  : 'Export Smartlead CSV'}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-sm font-medium text-foreground">
            Recommended workflow
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Attach and verify domains first, then create inboxes here for the
            delegated domains on each server. Use the filters below to stay
            scoped to one client or server while you provision.
          </p>
        </div>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatsCard label="Total Mailboxes" value={stats.totalMailboxes} />
            <StatsCard
              label="Warmup Enabled"
              value={stats.warmupEnabled}
              subtext={`${((stats.warmupEnabled / (stats.totalMailboxes || 1)) * 100).toFixed(0)}% of total`}
            />
            <StatsCard
              label="Avg Reputation"
              value={
                stats.avgWarmupReputation != null
                  ? `${stats.avgWarmupReputation}%`
                  : 'N/A'
              }
            />
            <StatsCard
              label="Issues"
              value={stats.withIssues}
              subtext={stats.withIssues > 0 ? 'Need attention' : 'All healthy'}
            />
          </div>
        )}

        <SmartleadSyncPanel
          mailboxes={mailboxes ?? []}
          isRefreshing={refreshSmartleadData.isPending}
          onRefresh={handleRefreshSmartleadData}
        />

        {exportSmartleadCsv.isPending && (
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex items-center gap-3 px-4 py-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  Checking SMTP/IMAP before export
                </p>
                <p className="text-xs text-muted-foreground">
                  Testing and repairing credentials for{' '}
                  {smartleadExportScopeLabel}. The download starts only after
                  every selected inbox passes.
                </p>
              </div>
            </div>
            <div className="h-1.5 overflow-hidden bg-muted">
              <div className="h-full w-1/2 animate-pulse rounded-r bg-primary" />
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="flex items-center gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search mailboxes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-border rounded-lg bg-background text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-muted-foreground" />
            <select
              value={clientFilter}
              onChange={(e) => {
                setClientFilter(e.target.value)
                setServerFilter('all')
              }}
              className="border border-border rounded-lg bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All Clients</option>
              {clients?.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
            <select
              value={serverFilter}
              onChange={(e) => setServerFilter(e.target.value)}
              className="border border-border rounded-lg bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All Servers</option>
              {serverOptions.map((server) => (
                <option key={server.id} value={server.id}>
                  {server.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="border border-border rounded-lg bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="disabled">Disabled</option>
            </select>
            <select
              value={warmupFilter}
              onChange={(e) => setWarmupFilter(e.target.value)}
              className="border border-border rounded-lg bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All Warmup</option>
              <option value="enabled">Warmup Enabled</option>
              <option value="disabled">Warmup Disabled</option>
              <option value="issues">With Issues</option>
            </select>
          </div>
        </div>

        {/* Bulk Actions */}
        <BulkActionsBar
          selectedCount={visibleSelectedIds.length}
          onEnableWarmup={handleBulkEnableWarmup}
          onDisableWarmup={handleBulkDisableWarmup}
          onPause={handleBulkPause}
          onResume={handleBulkResume}
          onRepairConnection={handleBulkRepairConnection}
          isRepairingConnection={
            bulkActionPending === 'repair_connection' && bulkOperation.isPending
          }
          onExportSmartleadCsv={handleExportSmartleadCsv}
          isExportingSmartleadCsv={exportSmartleadCsv.isPending}
          onRegisterSmartlead={handleOpenSmartleadModal}
          onDelete={handleBulkDelete}
          onClear={() => setSelectedIds([])}
        />

        {/* Table */}
        {!tableData || tableData.length === 0 ? (
          <div className="text-center py-16 bg-card border border-border rounded-xl">
            <Mail className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">
              {searchQuery ||
              statusFilter !== 'all' ||
              warmupFilter !== 'all' ||
              clientFilter !== 'all' ||
              serverFilter !== 'all'
                ? 'No mailboxes match your filters'
                : 'No mailboxes yet'}
            </h3>
            <p className="text-muted-foreground mb-6">
              {searchQuery ||
              statusFilter !== 'all' ||
              warmupFilter !== 'all' ||
              clientFilter !== 'all' ||
              serverFilter !== 'all'
                ? 'Try adjusting your search or filters'
                : 'Import inboxes to start sending emails'}
            </p>
            {!searchQuery &&
              statusFilter === 'all' &&
              warmupFilter === 'all' &&
              clientFilter === 'all' &&
              serverFilter === 'all' && (
                <button
                  onClick={() => setIsBulkImportOpen(true)}
                  className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
                >
                  <Upload className="h-4 w-4" />
                  Import inboxes
                </button>
              )}
          </div>
        ) : (
          <MailboxesTable
            mailboxes={tableData}
            selectedIds={visibleSelectedIds}
            onSelectAll={handleSelectAll}
            onSelectOne={handleSelectOne}
            onToggleWarmup={handleToggleWarmup}
            onDelete={handleDelete}
            onConfigure={handleConfigure}
            onConfigureImap={handleConfigureImap}
            onTestConnection={handleTestConnection}
            onSendEmail={handleSendEmail}
            onViewDns={handleViewDns}
          />
        )}

        {/* Modals */}
        <AddInboxModal
          key={`add-inbox-${selectedClientId ?? 'none'}-${selectedServerId ?? 'none'}`}
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          clientId={selectedClientId}
          serverId={selectedServerId}
        />

        <BulkImportInboxesModal
          key={`bulk-inboxes-${selectedClientId ?? 'none'}-${selectedServerId ?? 'none'}`}
          isOpen={isBulkImportOpen}
          onClose={() => setIsBulkImportOpen(false)}
          clientId={selectedClientId}
          serverId={selectedServerId}
        />

        <BulkRegisterSmartleadModal
          isOpen={isSmartleadModalOpen}
          onClose={() => {
            setIsSmartleadModalOpen(false)
            setSmartleadSelectedIds([])
          }}
          selectedIds={smartleadSelectedIds}
        />

        {configMailbox && (
          <WarmupConfigModal
            isOpen={isConfigModalOpen}
            onClose={() => {
              setIsConfigModalOpen(false)
              setConfigMailbox(null)
            }}
            mailboxEmail={configMailbox.email}
            currentConfig={configMailbox.warmupConfig}
            onSave={handleSaveWarmupConfig}
          />
        )}

        {sendEmailMailbox && (
          <SendEmailModal
            isOpen={isSendEmailModalOpen}
            onClose={() => {
              setIsSendEmailModalOpen(false)
              setSendEmailMailbox(null)
            }}
            fromEmail={sendEmailMailbox.email}
            onSend={handleSendEmailSubmit}
          />
        )}

        {imapMailbox && (
          <InboxImapModal
            isOpen={isImapModalOpen}
            onClose={() => {
              setIsImapModalOpen(false)
              setImapMailbox(null)
            }}
            serverId={imapMailbox.serverId}
            serverName={imapMailbox.serverName ?? imapMailbox.serverId}
          />
        )}

        <DnsRecordsModal
          isOpen={!!dnsMailbox}
          onClose={() => setDnsMailbox(null)}
          domain={
            dnsDomain
              ? {
                  ...dnsDomain,
                  serverName: dnsMailbox?.serverName,
                  clientName: dnsMailbox?.clientName,
                }
              : dnsDomain
          }
          contextLabel={dnsMailbox?.email}
          isLoading={isDnsDomainLoading}
        />
      </div>
    </div>
  )
}
