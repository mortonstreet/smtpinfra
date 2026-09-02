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
  Activity,
  MoreHorizontal,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  X,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const CONNECTION_OPERATION_BATCH_SIZE = 5
const CONNECTION_OPERATION_RETRY_DELAY_MS = 1200

type ConnectionOperationAction = 'check_connection' | 'repair_connection'

type ConnectionOperationFailure = {
  inboxId: string
  email?: string
  error: string
}

type ConnectionOperationProgress = {
  action: ConnectionOperationAction
  total: number
  completed: number
  passed: number
  failed: ConnectionOperationFailure[]
  fallbackCount: number
  batchIndex: number
  batchTotal: number
  currentBatchSize: number
  done: boolean
  error?: string
}

type ConnectionHealthFilter =
  | 'all'
  | 'healthy'
  | 'failing'
  | 'smtp_failed'
  | 'imap_failed'
  | 'unscanned'

type DeliverabilityHealthFilter =
  | 'all'
  | 'impaired'
  | 'mail_daemon'
  | 'bounced'
  | 'clean'

type MailboxConnectionHealthState =
  | 'healthy'
  | 'failing'
  | 'unverified'
  | 'unscanned'

type MailboxConnectionHealth = Pick<
  MailboxWithStats,
  'smtpHealth' | 'imapHealth'
>

type MailboxDeliverabilityHealth = Pick<
  MailboxWithStats,
  | 'deliveryImpaired'
  | 'recentBounceCount'
  | 'recentMailDaemonCount'
  | 'hasIssue'
  | 'issueSeverity'
  | 'smtpHealth'
  | 'imapHealth'
>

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

function splitIntoBatches<T>(items: T[], batchSize: number) {
  const batches: T[][] = []
  for (let index = 0; index < items.length; index += batchSize) {
    batches.push(items.slice(index, index + batchSize))
  }
  return batches
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function connectionOperationLabel(action: ConnectionOperationAction) {
  return action === 'repair_connection'
    ? 'Repairing SMTP/IMAP'
    : 'Scanning SMTP/IMAP'
}

function isFetchFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return /failed to fetch|networkerror|load failed/i.test(message)
}

function isRecoverableBulkRequestFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return (
    isFetchFailure(error) ||
    /timeout|timed out|bad gateway|gateway timeout|service unavailable|502|503|504|520|521|522|523|524/i.test(
      message,
    )
  )
}

function bulkRequestFailureMessage(error: unknown) {
  return error instanceof Error ? error.message : 'API request failed'
}

function getMailboxConnectionHealth(
  mailbox: MailboxConnectionHealth,
): MailboxConnectionHealthState {
  const smtp = mailbox.smtpHealth
  const imap = mailbox.imapHealth

  if (!smtp || !imap) return 'unscanned'
  if (smtp.success && imap.success) return 'healthy'
  // A probe that could not run says nothing about the mailbox. Counting it as
  // failing sends operators hunting for a mailbox bug when the checker is what
  // is broken, so it gets its own bucket.
  if (smtp.state === 'unknown' || imap.state === 'unknown') return 'unverified'
  return 'failing'
}

function matchesConnectionHealthFilter(
  mailbox: MailboxConnectionHealth,
  filter: ConnectionHealthFilter,
) {
  if (filter === 'all') return true
  if (filter === 'healthy') {
    return getMailboxConnectionHealth(mailbox) === 'healthy'
  }
  if (filter === 'failing') {
    return getMailboxConnectionHealth(mailbox) === 'failing'
  }
  if (filter === 'smtp_failed') {
    return mailbox.smtpHealth
      ? !mailbox.smtpHealth.success && mailbox.smtpHealth.state !== 'unknown'
      : false
  }
  if (filter === 'imap_failed') {
    return mailbox.imapHealth
      ? !mailbox.imapHealth.success && mailbox.imapHealth.state !== 'unknown'
      : false
  }
  return getMailboxConnectionHealth(mailbox) === 'unscanned'
}

function hasFailedVerifiedProbe(
  probe: MailboxWithStats['smtpHealth'] | MailboxWithStats['imapHealth'],
) {
  return Boolean(probe && !probe.success && probe.state !== 'unknown')
}

function isActuallyImpaired(mailbox: MailboxDeliverabilityHealth) {
  return Boolean(
    mailbox.deliveryImpaired ||
      (mailbox.recentMailDaemonCount ?? 0) > 0 ||
      (mailbox.recentBounceCount ?? 0) > 0 ||
      hasFailedVerifiedProbe(mailbox.smtpHealth) ||
      hasFailedVerifiedProbe(mailbox.imapHealth) ||
      (mailbox.hasIssue &&
        (mailbox.issueSeverity === 'error' ||
          mailbox.issueSeverity === 'critical')),
  )
}

function matchesDeliveryHealthFilter(
  mailbox: MailboxDeliverabilityHealth,
  filter: DeliverabilityHealthFilter,
) {
  if (filter === 'all') return true
  if (filter === 'impaired') return isActuallyImpaired(mailbox)
  if (filter === 'mail_daemon') return (mailbox.recentMailDaemonCount ?? 0) > 0
  if (filter === 'bounced') return (mailbox.recentBounceCount ?? 0) > 0
  return !isActuallyImpaired(mailbox)
}

function ConnectionOperationProgressPanel({
  progress,
  onDismiss,
}: {
  progress: ConnectionOperationProgress
  onDismiss: () => void
}) {
  const percent =
    progress.total > 0
      ? Math.min(100, Math.round((progress.completed / progress.total) * 100))
      : 0
  const latestFailures = progress.failed.slice(-4).reverse()
  const label = connectionOperationLabel(progress.action)
  const Icon = progress.action === 'repair_connection' ? ShieldCheck : Activity

  return (
    <div className="fixed bottom-6 right-6 z-50 w-[min(440px,calc(100vw-32px))] rounded-xl border border-border bg-background p-4 shadow-lg">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Icon
              className={`h-4 w-4 ${
                progress.done
                  ? progress.failed.length > 0
                    ? 'text-amber-600'
                    : 'text-green-600'
                  : 'animate-pulse text-primary'
              }`}
            />
            <p className="text-sm font-medium text-foreground">
              {progress.done ? `${label} finished` : label}
            </p>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {progress.completed} of {progress.total} inboxes checked
            {!progress.done && progress.batchTotal > 0
              ? ` - batch ${progress.batchIndex}/${progress.batchTotal}`
              : ''}
            {progress.fallbackCount > 0
              ? ` - ${progress.fallbackCount} batch fallback${progress.fallbackCount === 1 ? '' : 's'}`
              : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-sm font-semibold text-foreground">
            {percent}%
          </span>
          {progress.done && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Dismiss SMTP/IMAP progress"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all duration-300 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-md bg-muted/40 px-2 py-1.5">
          <p className="text-sm font-semibold text-green-600">
            {progress.passed}
          </p>
          <p className="text-[11px] text-muted-foreground">Passed</p>
        </div>
        <div className="rounded-md bg-muted/40 px-2 py-1.5">
          <p className="text-sm font-semibold text-red-600">
            {progress.failed.length}
          </p>
          <p className="text-[11px] text-muted-foreground">Failing</p>
        </div>
        <div className="rounded-md bg-muted/40 px-2 py-1.5">
          <p className="text-sm font-semibold text-foreground">
            {progress.done ? 0 : progress.currentBatchSize}
          </p>
          <p className="text-[11px] text-muted-foreground">Active</p>
        </div>
      </div>

      {progress.error && (
        <div className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {progress.error}
        </div>
      )}

      {!progress.error && progress.fallbackCount > 0 && (
        <div className="mt-3 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-1.5 text-xs text-amber-700">
          One or more bulk API requests dropped, so the run continued with
          individual inbox checks.
        </div>
      )}

      {latestFailures.length > 0 && (
        <div className="mt-3 rounded-md border border-border bg-muted/20 p-2">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">
              Recent failures
            </p>
            <p className="text-[11px] text-muted-foreground">
              {progress.failed.length} total
            </p>
          </div>
          <div className="max-h-28 space-y-1 overflow-y-auto">
            {latestFailures.map((failure, failureIndex) => (
              <div
                key={`${failure.inboxId}-${failure.error}-${failureIndex}`}
                title={failure.error}
                className="flex items-center gap-2 rounded bg-background/70 px-2 py-1.5 text-xs"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                <span className="min-w-0 flex-1 truncate font-mono text-foreground">
                  {failure.email ?? failure.inboxId}
                </span>
                <span className="max-w-[160px] truncate text-muted-foreground">
                  {failure.error}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {progress.done && progress.failed.length === 0 && (
        <div className="mt-3 flex items-center gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-1.5 text-xs text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5" />
          SMTP and IMAP passed for every checked inbox.
        </div>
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
  const [connectionHealthFilter, setConnectionHealthFilter] =
    useState<ConnectionHealthFilter>('all')
  const [deliveryHealthFilter, setDeliveryHealthFilter] =
    useState<DeliverabilityHealthFilter>('all')
  const [clientFilter, setClientFilter] = useState<string>('all')
  const [serverFilter, setServerFilter] = useState<string>('all')
  const [bulkActionPending, setBulkActionPending] = useState<string | null>(
    null,
  )
  const [connectionProgress, setConnectionProgress] =
    useState<ConnectionOperationProgress | null>(null)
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

  const scopedMailboxes = useMemo(() => {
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

  const connectionHealthCounts = useMemo(() => {
    return scopedMailboxes.reduce(
      (counts, mailbox) => {
        const health = getMailboxConnectionHealth(mailbox)
        counts[health]++
        if (mailbox.smtpHealth && !mailbox.smtpHealth.success) {
          counts.smtpFailed++
        }
        if (mailbox.imapHealth && !mailbox.imapHealth.success) {
          counts.imapFailed++
        }
        return counts
      },
      {
        healthy: 0,
        failing: 0,
        unverified: 0,
        unscanned: 0,
        smtpFailed: 0,
        imapFailed: 0,
      },
    )
  }, [scopedMailboxes])

  const overallConnectionHealthCounts = useMemo(() => {
    return (mailboxes ?? []).reduce(
      (counts, mailbox) => {
        const health = getMailboxConnectionHealth(mailbox)
        counts[health]++
        return counts
      },
      {
        healthy: 0,
        failing: 0,
        unverified: 0,
        unscanned: 0,
      },
    )
  }, [mailboxes])

  const deliveryHealthCounts = useMemo(() => {
    return scopedMailboxes.reduce(
      (counts, mailbox) => {
        if (isActuallyImpaired(mailbox)) {
          counts.impaired++
        } else {
          counts.clean++
        }
        if ((mailbox.recentMailDaemonCount ?? 0) > 0) {
          counts.mailDaemon++
        }
        if ((mailbox.recentBounceCount ?? 0) > 0) {
          counts.bounced++
        }
        return counts
      },
      {
        impaired: 0,
        mailDaemon: 0,
        bounced: 0,
        clean: 0,
      },
    )
  }, [scopedMailboxes])

  const overallDeliveryHealthCounts = useMemo(() => {
    return (mailboxes ?? []).reduce(
      (counts, mailbox) => {
        if (isActuallyImpaired(mailbox)) {
          counts.impaired++
        } else {
          counts.clean++
        }
        if ((mailbox.recentMailDaemonCount ?? 0) > 0) {
          counts.mailDaemon++
        }
        if ((mailbox.recentBounceCount ?? 0) > 0) {
          counts.bounced++
        }
        return counts
      },
      {
        impaired: 0,
        mailDaemon: 0,
        bounced: 0,
        clean: 0,
      },
    )
  }, [mailboxes])

  const filteredMailboxes = useMemo(() => {
    return scopedMailboxes.filter(
      (mailbox) =>
        matchesConnectionHealthFilter(mailbox, connectionHealthFilter) &&
        matchesDeliveryHealthFilter(mailbox, deliveryHealthFilter),
    )
  }, [connectionHealthFilter, deliveryHealthFilter, scopedMailboxes])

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
      smtpHealth: m.smtpHealth,
      imapHealth: m.imapHealth,
      connectionLastCheckedAt: m.connectionLastCheckedAt,
      recentBounceCount: m.recentBounceCount ?? 0,
      recentMailDaemonCount: m.recentMailDaemonCount ?? 0,
      lastBounceAt: m.lastBounceAt,
      lastBounceCode: m.lastBounceCode,
      lastBounceMessage: m.lastBounceMessage,
      lastMailDaemonAt: m.lastMailDaemonAt,
      lastMailDaemonFromAddress: m.lastMailDaemonFromAddress,
      lastMailDaemonSubject: m.lastMailDaemonSubject,
      lastMailDaemonPreview: m.lastMailDaemonPreview,
      deliveryImpaired: m.deliveryImpaired ?? false,
      deliveryImpairmentReason: m.deliveryImpairmentReason,
      deliveryLastSignalAt: m.deliveryLastSignalAt,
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
      const reconciliation = result.smartleadReconciliation

      if (reconciliation) {
        const summary = `${reconciliation.matched} of ${reconciliation.localTotal} local inboxes found in Smartlead (${reconciliation.smartleadLiveTotal} live).`
        const followUp =
          result.queuedCount > 0
            ? ` Refreshing stats for ${result.queuedCount}.`
            : ''
        if (reconciliation.missingFromSmartlead > 0) {
          toast.warning(
            `${summary} ${reconciliation.missingFromSmartlead} missing from Smartlead.${followUp}`,
          )
        } else {
          toast.success(`${summary}${followUp}`)
        }
        return
      }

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

  const runConnectionOperation = async (
    inboxIds: string[],
    action: ConnectionOperationAction,
    scopeLabel: string,
  ) => {
    const uniqueInboxIds = [...new Set(inboxIds)]
    if (uniqueInboxIds.length === 0) {
      toast.error('No inboxes available')
      return
    }

    const batches = splitIntoBatches(
      uniqueInboxIds,
      CONNECTION_OPERATION_BATCH_SIZE,
    )
    let completed = 0
    let passed = 0
    let fallbackCount = 0
    const failed: ConnectionOperationFailure[] = []
    const mailboxEmailById = new Map(
      (mailboxes ?? []).map((mailbox) => [mailbox.id, mailbox.email]),
    )

    const updateConnectionProgress = (done = false, error?: string) => {
      setConnectionProgress((current) =>
        current
          ? {
              ...current,
              completed,
              passed,
              failed: [...failed],
              fallbackCount,
              currentBatchSize: done ? 0 : current.currentBatchSize,
              done,
              error,
            }
          : current,
      )
    }

    const markRequestFailure = (inboxId: string, error: unknown) => {
      const message = bulkRequestFailureMessage(error)
      failed.push({
        inboxId,
        email: mailboxEmailById.get(inboxId),
        error: `API request dropped: ${message}`,
      })
    }

    const runIndividualFallback = async (batch: string[]) => {
      fallbackCount++
      setConnectionProgress((current) =>
        current
          ? {
              ...current,
              fallbackCount,
              currentBatchSize: 1,
            }
          : current,
      )

      for (const inboxId of batch) {
        try {
          const result = await bulkOperation.mutateAsync({
            action,
            inboxIds: [inboxId],
          })
          passed += result.affected
          failed.push(...(result.failed ?? []))
        } catch (singleError) {
          markRequestFailure(inboxId, singleError)
        } finally {
          completed++
          updateConnectionProgress()
        }
      }
    }

    setBulkActionPending(action)
    setConnectionProgress({
      action,
      total: uniqueInboxIds.length,
      completed: 0,
      passed: 0,
      failed: [],
      fallbackCount: 0,
      batchIndex: 0,
      batchTotal: batches.length,
      currentBatchSize: 0,
      done: false,
    })

    try {
      for (const [index, batch] of batches.entries()) {
        setConnectionProgress((current) =>
          current
            ? {
                ...current,
                batchIndex: index + 1,
                currentBatchSize: batch.length,
              }
            : current,
        )

        let result: Awaited<ReturnType<typeof bulkOperation.mutateAsync>>
        try {
          result = await bulkOperation.mutateAsync({
            action,
            inboxIds: batch,
          })
        } catch (error) {
          if (!isRecoverableBulkRequestFailure(error)) throw error

          await wait(CONNECTION_OPERATION_RETRY_DELAY_MS)
          try {
            result = await bulkOperation.mutateAsync({
              action,
              inboxIds: batch,
            })
          } catch (retryError) {
            if (!isRecoverableBulkRequestFailure(retryError)) throw retryError
            await runIndividualFallback(batch)
            continue
          }
        }
        completed += batch.length
        passed += result.affected
        failed.push(...(result.failed ?? []))

        setConnectionProgress((current) =>
          current
            ? {
                ...current,
                completed,
                passed,
                failed: [...failed],
                fallbackCount,
                currentBatchSize: 0,
              }
            : current,
        )
      }

      completed = uniqueInboxIds.length
      updateConnectionProgress(true)

      if (failed.length > 0) {
        const firstFailure = failed[0]
        toast.error(
          `${connectionOperationLabel(action)} checked ${passed} inbox(es); ${failed.length} failing. ${
            firstFailure.email ? `${firstFailure.email}: ` : ''
          }${firstFailure.error}`,
        )
        return
      }

      toast.success(`SMTP/IMAP ready for ${passed} ${scopeLabel}`)
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : `Failed to ${connectionOperationLabel(action).toLowerCase()}`
      updateConnectionProgress(true, message)
      toast.error(message)
    } finally {
      setBulkActionPending(null)
    }
  }

  const handleBulkScanConnection = async () => {
    await runConnectionOperation(
      visibleSelectedIds,
      'check_connection',
      'selected mailbox(es)',
    )
  }

  const handleScanFilteredConnections = async () => {
    await runConnectionOperation(
      filteredMailboxes.map((mailbox) => mailbox.id),
      'check_connection',
      'filtered mailbox(es)',
    )
  }

  const handleBulkRepairConnection = async () => {
    if (visibleSelectedIds.length === 0) {
      toast.error('Select inboxes to repair')
      return
    }

    await runConnectionOperation(
      visibleSelectedIds,
      'repair_connection',
      'selected mailbox(es)',
    )
  }

  const handleRepairFilteredConnections = async () => {
    try {
      await runConnectionOperation(
        filteredMailboxes.map((mailbox) => mailbox.id),
        'repair_connection',
        'filtered mailbox(es)',
      )
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to repair SMTP/IMAP',
      )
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

  const isConnectionOperationActive = Boolean(
    connectionProgress && !connectionProgress.done,
  )
  const isScanningConnection =
    bulkActionPending === 'check_connection' && isConnectionOperationActive
  const isRepairingConnection =
    bulkActionPending === 'repair_connection' && isConnectionOperationActive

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
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  className="flex items-center gap-2 px-4 py-2 border border-border rounded-lg hover:bg-muted/50 transition-colors"
                  disabled={isConnectionOperationActive}
                >
                  <MoreHorizontal className="h-4 w-4" />
                  More
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem
                  onClick={handleScanFilteredConnections}
                  disabled={
                    filteredMailboxes.length === 0 ||
                    isConnectionOperationActive ||
                    exportSmartleadCsv.isPending
                  }
                >
                  <Activity className="mr-2 h-4 w-4" />
                  Scan filtered SMTP/IMAP
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleRepairFilteredConnections}
                  disabled={
                    filteredMailboxes.length === 0 ||
                    isConnectionOperationActive ||
                    exportSmartleadCsv.isPending
                  }
                >
                  <ShieldCheck className="mr-2 h-4 w-4" />
                  Repair filtered SMTP/IMAP
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleExportSmartleadCsv}
                  disabled={
                    smartleadExportIds.length === 0 ||
                    exportSmartleadCsv.isPending ||
                    isConnectionOperationActive
                  }
                >
                  {exportSmartleadCsv.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Export Smartlead CSV
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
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
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-8">
            <StatsCard
              label="Total Mailboxes"
              value={stats.totalMailboxes}
              subtext={
                stats.smartleadLastCheckedAt
                  ? `${stats.smartleadMissing} not in Smartlead`
                  : 'Rows in SMTP INFRA'
              }
            />
            <StatsCard
              label="SMTP/IMAP Healthy"
              value={overallConnectionHealthCounts.healthy}
              subtext="Last scan passed both"
            />
            <StatsCard
              label="SMTP/IMAP Failing"
              value={overallConnectionHealthCounts.failing}
              subtext={
                overallConnectionHealthCounts.failing > 0
                  ? 'Needs repair before export'
                  : 'No transport failures'
              }
            />
            <StatsCard
              label="Actually Impaired"
              value={overallDeliveryHealthCounts.impaired}
              subtext={
                overallDeliveryHealthCounts.impaired > 0
                  ? 'Daemon, bounce, or failed probe'
                  : 'No impairment signals'
              }
            />
            <StatsCard
              label="MAILER-DAEMON"
              value={overallDeliveryHealthCounts.mailDaemon}
              subtext="Last 7 days"
            />
            <StatsCard
              label="Could Not Verify"
              value={overallConnectionHealthCounts.unverified}
              subtext={
                overallConnectionHealthCounts.unverified > 0
                  ? 'Probe blocked, not a mailbox fault'
                  : 'All probes completed'
              }
            />
            <StatsCard
              label="Not Scanned"
              value={overallConnectionHealthCounts.unscanned}
              subtext="Run health scan"
            />
            <StatsCard
              label="Inboxes With Issues"
              value={stats.withIssues}
              subtext="DNS, auth, or transport"
            />
          </div>
        )}

        <SmartleadSyncPanel
          mailboxes={mailboxes ?? []}
          stats={stats}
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
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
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
          <div className="flex flex-wrap items-center gap-2">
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
              value={connectionHealthFilter}
              onChange={(e) =>
                setConnectionHealthFilter(
                  e.target.value as ConnectionHealthFilter,
                )
              }
              className="border border-border rounded-lg bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All SMTP/IMAP</option>
              <option value="healthy">
                Healthy ({connectionHealthCounts.healthy})
              </option>
              <option value="failing">
                Failing ({connectionHealthCounts.failing})
              </option>
              <option value="smtp_failed">
                SMTP failed ({connectionHealthCounts.smtpFailed})
              </option>
              <option value="imap_failed">
                IMAP failed ({connectionHealthCounts.imapFailed})
              </option>
              <option value="unscanned">
                Not scanned ({connectionHealthCounts.unscanned})
              </option>
            </select>
            <select
              value={deliveryHealthFilter}
              onChange={(e) =>
                setDeliveryHealthFilter(
                  e.target.value as DeliverabilityHealthFilter,
                )
              }
              className="border border-border rounded-lg bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">All Delivery</option>
              <option value="impaired">
                Actually impaired ({deliveryHealthCounts.impaired})
              </option>
              <option value="mail_daemon">
                MAILER-DAEMON ({deliveryHealthCounts.mailDaemon})
              </option>
              <option value="bounced">
                Bounced ({deliveryHealthCounts.bounced})
              </option>
              <option value="clean">
                No impairment ({deliveryHealthCounts.clean})
              </option>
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
          onScanConnection={handleBulkScanConnection}
          isScanningConnection={isScanningConnection}
          onRepairConnection={handleBulkRepairConnection}
          isRepairingConnection={isRepairingConnection}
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
              connectionHealthFilter !== 'all' ||
              deliveryHealthFilter !== 'all' ||
              warmupFilter !== 'all' ||
              clientFilter !== 'all' ||
              serverFilter !== 'all'
                ? 'No mailboxes match your filters'
                : 'No mailboxes yet'}
            </h3>
            <p className="text-muted-foreground mb-6">
              {searchQuery ||
              statusFilter !== 'all' ||
              connectionHealthFilter !== 'all' ||
              deliveryHealthFilter !== 'all' ||
              warmupFilter !== 'all' ||
              clientFilter !== 'all' ||
              serverFilter !== 'all'
                ? 'Try adjusting your search or filters'
                : 'Import inboxes to start sending emails'}
            </p>
            {!searchQuery &&
              statusFilter === 'all' &&
              connectionHealthFilter === 'all' &&
              deliveryHealthFilter === 'all' &&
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

        {connectionProgress && (
          <ConnectionOperationProgressPanel
            progress={connectionProgress}
            onDismiss={() => setConnectionProgress(null)}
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
