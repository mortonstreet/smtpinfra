'use client'

import { useMemo, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { useActiveOrganization } from '@/lib/auth-client'
import {
  ArrowLeft,
  Server,
  Globe,
  Mail,
  Copy,
  Download,
  Settings,
  Plus,
  Upload,
  Trash2,
  RefreshCw,
  CheckCircle,
  XCircle,
  Clock,
  Wrench,
  Loader2,
} from 'lucide-react'
import {
  useServer,
  useDeleteServer,
  useTestServerConnection,
  useTestServerProvisioning,
  useBootstrapServer,
  useDomains,
  useInboxes,
  useDeleteDomain,
  useProvisionDomainDns,
  useVerifyDomainDns,
  useBulkDomainOperation,
  useDeleteInbox,
  useUpdateServer,
  type Domain,
  type Inbox,
  type ServerConnectionTestResult,
  type ServerProvisioningResult,
} from '@/hooks/api/useServers'
import { useExportSmartleadCsv } from '@/hooks/api/useMailboxes'
import { useDeprovisionMailServer } from '@/hooks/api/useInfrastructure'
import { useServerConnectionLogs } from '@/hooks/api/useLogs'
import { useClients } from '@/hooks/api/useSettings'
import { ServerLogsList, LogDetailModal } from '@/components/logs'
import {
  connectionResultStatus,
  summarizeConnectionFailure,
  summarizeProvisioningFailure,
} from '@/lib/server-diagnostics'
import {
  dnsRecordDotClass,
  getDomainDnsStatusSummary,
  parseDomainDnsStatus,
} from '@/lib/domain-dns-status'
import { DBServerConnectionLog } from '@shared/types/src'
import { toast } from 'sonner'
import AddDomainModal from '@/components/servers/AddDomainModal'
import BulkImportDomainsModal from '@/components/servers/BulkImportDomainsModal'
import BulkImportInboxesModal from '@/components/servers/BulkImportInboxesModal'
import DnsRecordsModal from '@/components/servers/DnsRecordsModal'
import ServerDeleteConfirmModal from '@/components/servers/ServerDeleteConfirmModal'

type Tab = 'overview' | 'domains' | 'inboxes' | 'settings'
type DomainStatusFilter = 'all' | 'failed' | 'verified' | 'pending'

type EditableNameserver = {
  host: string
  ip: string
}

type SelectedServerLog = {
  type: 'server'
  log: DBServerConnectionLog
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

const BULK_VERIFY_CONCURRENCY = 8
const BULK_PROVISION_CONCURRENCY = 3

const MANAGED_CLOUD_PROVIDERS = new Set([
  'hetzner',
  'contabo',
  'vultr',
  'rarecloud',
  'ovhcloud',
])

const isManagedCloudProvider = (provider?: string | null) =>
  Boolean(provider && MANAGED_CLOUD_PROVIDERS.has(provider))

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

function parseServerSshConfig(sshConfig: unknown): {
  host?: string
  port?: number
  pdnsApiKey?: string
  mailboxAddCommand?: string
  mailboxRemoveCommand?: string
  nameservers?: Array<{ host: string; ip?: string; ipv6?: string }>
} | null {
  if (!sshConfig) return null
  if (typeof sshConfig === 'string') return JSON.parse(sshConfig)
  return sshConfig as {
    host?: string
    port?: number
    pdnsApiKey?: string
    mailboxAddCommand?: string
    mailboxRemoveCommand?: string
    nameservers?: Array<{ host: string; ip?: string; ipv6?: string }>
  }
}

function StatusBadge({ status }: { status: string }) {
  const statusConfig: Record<
    string,
    { color: string; label: string; icon: React.ElementType }
  > = {
    connected: {
      color: 'bg-green-500/10 text-green-700',
      label: 'Connected',
      icon: CheckCircle,
    },
    disconnected: {
      color: 'bg-muted text-muted-foreground',
      label: 'Disconnected',
      icon: XCircle,
    },
    error: {
      color: 'bg-destructive/10 text-destructive',
      label: 'Error',
      icon: XCircle,
    },
    warning: {
      color: 'bg-amber-500/10 text-amber-700',
      label: 'Warning',
      icon: Clock,
    },
    degraded: {
      color: 'bg-amber-500/10 text-amber-700',
      label: 'Warning',
      icon: Clock,
    },
    checking: {
      color: 'bg-amber-500/10 text-amber-700',
      label: 'Checking...',
      icon: Clock,
    },
    active: {
      color: 'bg-green-500/10 text-green-700',
      label: 'Active',
      icon: CheckCircle,
    },
    paused: {
      color: 'bg-amber-500/10 text-amber-700',
      label: 'Paused',
      icon: Clock,
    },
    disabled: {
      color: 'bg-muted text-muted-foreground',
      label: 'Disabled',
      icon: XCircle,
    },
  }

  const config = statusConfig[status] || statusConfig.disconnected
  const Icon = config.icon

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${config.color}`}
    >
      <Icon className="h-3 w-3" />
      {config.label}
    </span>
  )
}

function getDomainStatusFilter(
  domain: Domain,
): Exclude<DomainStatusFilter, 'all'> {
  const status = getDomainDnsStatusSummary(domain.dnsStatus, domain.verifiedAt)

  if (status.state === 'verified') return 'verified'
  if (
    status.state === 'provision_failed' ||
    status.state === 'public_dns_failed'
  ) {
    return 'failed'
  }

  return 'pending'
}

function DomainRow({
  domain,
  selected,
  onSelect,
  onViewDns,
  onVerify,
  onProvision,
  onDelete,
}: {
  domain: Domain
  selected: boolean
  onSelect: (id: string, selected: boolean) => void
  onViewDns: (domain: Domain) => void
  onVerify: (id: string) => void
  onProvision: (id: string) => void
  onDelete: (id: string) => void
}) {
  const dnsStatus = parseDomainDnsStatus(domain.dnsStatus)
  const dnsSummary = getDomainDnsStatusSummary(
    domain.dnsStatus,
    domain.verifiedAt,
  )
  const isDnsVerified = dnsSummary.state === 'verified'
  const isDnsFailure =
    dnsSummary.state === 'provision_failed' ||
    dnsSummary.state === 'public_dns_failed'
  const DnsSummaryIcon = isDnsVerified
    ? CheckCircle
    : isDnsFailure
      ? XCircle
      : Clock
  const dnsSummaryColor = isDnsVerified
    ? 'text-green-600'
    : isDnsFailure
      ? 'text-red-600'
      : 'text-yellow-600'

  return (
    <tr className="border-b border-border hover:bg-muted/50">
      <td className="w-10 py-3 px-4">
        <input
          type="checkbox"
          checked={selected}
          onChange={(event) => onSelect(domain.id, event.target.checked)}
          aria-label={`Select ${domain.name}`}
          className="rounded border-border"
        />
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-3">
          <Globe className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium text-foreground">{domain.name}</span>
        </div>
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 text-sm ${dnsSummaryColor}`}
          >
            <DnsSummaryIcon className="h-4 w-4" />
            {dnsSummary.label}
          </span>
        </div>
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${dnsRecordDotClass(dnsStatus.spf)}`}
          ></span>
          <span className="text-xs text-muted-foreground">SPF</span>
          <span
            className={`w-2 h-2 rounded-full ${dnsRecordDotClass(dnsStatus.dkim)}`}
          ></span>
          <span className="text-xs text-muted-foreground">DKIM</span>
          <span
            className={`w-2 h-2 rounded-full ${dnsRecordDotClass(dnsStatus.dmarc)}`}
          ></span>
          <span className="text-xs text-muted-foreground">DMARC</span>
        </div>
      </td>
      <td className="py-3 px-4 text-center">
        <span className="text-muted-foreground">{domain.inboxCount ?? 0}</span>
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2 justify-end">
          <button
            onClick={() => onViewDns(domain)}
            className="p-1.5 text-muted-foreground hover:text-primary hover:bg-muted rounded transition-colors"
            title="View DNS records"
          >
            <Globe className="h-4 w-4" />
          </button>
          <button
            onClick={() => onVerify(domain.id)}
            className="p-1.5 text-muted-foreground hover:text-primary hover:bg-muted rounded transition-colors"
            title="Verify DNS"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            onClick={() => onProvision(domain.id)}
            className="p-1.5 text-muted-foreground hover:text-primary hover:bg-muted rounded transition-colors"
            title="Repair DNS"
          >
            <Wrench className="h-4 w-4" />
          </button>
          <button
            onClick={() => onDelete(domain.id)}
            className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded transition-colors"
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  )
}

function InboxRow({
  inbox,
  onDelete,
}: {
  inbox: Inbox
  onDelete: (id: string) => void
}) {
  return (
    <tr className="border-b border-border hover:bg-muted/50">
      <td className="py-3 px-4">
        <div className="flex items-center gap-3">
          <Mail className="h-4 w-4 text-muted-foreground" />
          <div>
            <span className="font-medium text-foreground">{inbox.email}</span>
            <p className="text-xs text-muted-foreground">{inbox.displayName}</p>
          </div>
        </div>
      </td>
      <td className="py-3 px-4">
        <span className="text-sm text-muted-foreground">
          {inbox.domainName}
        </span>
      </td>
      <td className="py-3 px-4">
        <StatusBadge status={inbox.status} />
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2 justify-end">
          <button
            onClick={() => onDelete(inbox.id)}
            className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded transition-colors"
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  )
}

export default function ServerDetailPage() {
  const params = useParams()
  const router = useRouter()
  const serverId = params.serverId as string
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const [activeTab, setActiveTab] = useState<Tab>('overview')
  const [isAddDomainOpen, setIsAddDomainOpen] = useState(false)
  const [isBulkDomainImportOpen, setIsBulkDomainImportOpen] = useState(false)
  const [isBulkInboxImportOpen, setIsBulkInboxImportOpen] = useState(false)
  const [bulkInboxDomainIds, setBulkInboxDomainIds] = useState<string[]>([])
  const [editingSsh, setEditingSsh] = useState(false)
  const [selectedClientId, setSelectedClientId] = useState<string | undefined>(
    undefined,
  )
  const [sshForm, setSshForm] = useState<{
    host: string
    port: number
    pdnsApiKey: string
    mailboxAddCommand: string
    mailboxRemoveCommand: string
    nameservers: EditableNameserver[]
  }>({
    host: '',
    port: 22,
    pdnsApiKey: '',
    mailboxAddCommand: '',
    mailboxRemoveCommand: '',
    nameservers: [
      { host: '', ip: '' },
      { host: '', ip: '' },
    ],
  })
  const [connectionResult, setConnectionResult] =
    useState<ServerConnectionTestResult | null>(null)
  const [provisioningResult, setProvisioningResult] =
    useState<ServerProvisioningResult | null>(null)
  const [selectedLog, setSelectedLog] = useState<SelectedServerLog | null>(null)
  const [selectedDnsDomain, setSelectedDnsDomain] = useState<Domain | null>(
    null,
  )
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const [domainStatusFilter, setDomainStatusFilter] =
    useState<DomainStatusFilter>('all')
  const [selectedDomainIds, setSelectedDomainIds] = useState<string[]>([])

  const { data: server, isLoading } = useServer(serverId)
  const domainsQuery = useDomains(serverId)
  const inboxesQuery = useInboxes(serverId)
  const { data: domains } = domainsQuery
  const { data: inboxes } = inboxesQuery
  const { data: clients } = useClients()
  const serverLogsQuery = useServerConnectionLogs(orgId, {
    serverId,
    page: 1,
    limit: 5,
  })
  const deleteServer = useDeleteServer()
  const deprovisionMailServer = useDeprovisionMailServer()
  const testConnection = useTestServerConnection()
  const testProvisioning = useTestServerProvisioning()
  const bootstrapServer = useBootstrapServer()
  const deleteDomain = useDeleteDomain()
  const provisionDns = useProvisionDomainDns()
  const verifyDns = useVerifyDomainDns()
  const bulkDomainOperation = useBulkDomainOperation()
  const deleteInbox = useDeleteInbox()
  const updateServer = useUpdateServer()
  const exportSmartleadCsv = useExportSmartleadCsv()

  const sshConfig = parseServerSshConfig(server?.sshConfig)
  const configuredNameservers = sshConfig?.nameservers ?? []
  const configuredNameserverHosts = configuredNameservers.map(
    (nameserver) => nameserver.host,
  )
  const effectiveClientId = selectedClientId ?? server?.clientId ?? ''
  const recentServerLogs = serverLogsQuery.data?.data ?? []
  const domainStatusCounts = useMemo(() => {
    const counts: Record<DomainStatusFilter, number> = {
      all: domains?.length ?? 0,
      failed: 0,
      verified: 0,
      pending: 0,
    }

    for (const domain of domains ?? []) {
      counts[getDomainStatusFilter(domain)] += 1
    }

    return counts
  }, [domains])
  const filteredDomains = useMemo(() => {
    if (!domains) return []
    if (domainStatusFilter === 'all') return domains

    return domains.filter(
      (domain) => getDomainStatusFilter(domain) === domainStatusFilter,
    )
  }, [domains, domainStatusFilter])
  const visibleDomainIds = useMemo(
    () => filteredDomains.map((domain) => domain.id),
    [filteredDomains],
  )
  const selectedVisibleDomainIds = useMemo(
    () => selectedDomainIds.filter((id) => visibleDomainIds.includes(id)),
    [selectedDomainIds, visibleDomainIds],
  )
  const verifiedDomains = useMemo(
    () =>
      (domains ?? []).filter(
        (domain) => getDomainStatusFilter(domain) === 'verified',
      ),
    [domains],
  )
  const selectedVerifiedDomainIds = useMemo(() => {
    const selectedIds = new Set(selectedVisibleDomainIds)

    return verifiedDomains
      .filter((domain) => selectedIds.has(domain.id))
      .map((domain) => domain.id)
  }, [selectedVisibleDomainIds, verifiedDomains])
  const allVisibleDomainsSelected =
    visibleDomainIds.length > 0 &&
    selectedVisibleDomainIds.length === visibleDomainIds.length
  const domainFilters = [
    { id: 'all' as const, label: 'All', count: domainStatusCounts.all },
    {
      id: 'failed' as const,
      label: 'Failed',
      count: domainStatusCounts.failed,
    },
    {
      id: 'verified' as const,
      label: 'Verified',
      count: domainStatusCounts.verified,
    },
    {
      id: 'pending' as const,
      label: 'Pending',
      count: domainStatusCounts.pending,
    },
  ]
  const isBulkDomainActionPending =
    verifyDns.isPending ||
    provisionDns.isPending ||
    bulkDomainOperation.isPending

  const copyNameserver = async (value: string) => {
    await navigator.clipboard.writeText(value)
    toast.success('Nameserver copied')
  }

  const copyAllNameservers = async () => {
    if (configuredNameserverHosts.length === 0) return
    await navigator.clipboard.writeText(configuredNameserverHosts.join('\n'))
    toast.success('Nameservers copied')
  }

  const openBulkInboxImport = (domainIds?: string[]) => {
    const initialIds =
      domainIds && domainIds.length > 0
        ? domainIds
        : verifiedDomains.map((domain) => domain.id)

    if (initialIds.length === 0) {
      toast.error('Verify at least one domain before generating inboxes')
      return
    }

    setBulkInboxDomainIds(initialIds)
    setIsBulkInboxImportOpen(true)
  }

  const closeBulkInboxImport = () => {
    setIsBulkInboxImportOpen(false)
  }

  const handleCopyVerifiedDomains = async () => {
    if (verifiedDomains.length === 0) {
      toast.error('No verified domains to copy')
      return
    }

    await navigator.clipboard.writeText(
      verifiedDomains.map((domain) => domain.name).join('\n'),
    )
    toast.success(
      `Copied ${verifiedDomains.length} verified domain${
        verifiedDomains.length === 1 ? '' : 's'
      }`,
    )
  }

  const handleTestConnection = async () => {
    try {
      const result = await testConnection.mutateAsync(serverId)
      setConnectionResult(result)
      if (result.connected) {
        toast.success(`Connection successful! (${result.responseTime}ms)`)
      } else if (result.provisioningCanContinue) {
        toast.warning(`SMTP warning: ${summarizeConnectionFailure(result)}`)
      } else {
        toast.error(`Connection failed: ${summarizeConnectionFailure(result)}`)
      }
    } catch {
      toast.error('Failed to test connection')
    }
  }

  const handleTestProvisioning = async () => {
    try {
      const result = await testProvisioning.mutateAsync(serverId)
      setProvisioningResult(result)
      if (result.success) {
        toast.success('Provisioning path is healthy')
      } else {
        toast.error(
          `Provisioning failed: ${summarizeProvisioningFailure(result)}`,
        )
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to test provisioning',
      )
    }
  }

  const handleBootstrap = async () => {
    if (
      !confirm(
        'Repair mailbox provisioning on this server? This installs or refreshes Postfix, Dovecot, OpenDKIM, PowerDNS, firewall rules, DNS/PTR settings when available, and the mailbox helper scripts.',
      )
    ) {
      return
    }

    try {
      const result = await bootstrapServer.mutateAsync(serverId)
      if (result.provisioning) {
        setProvisioningResult(result.provisioning)
      }

      const failedStep = result.steps.find((step) => !step.success)
      if (result.success) {
        if (failedStep) {
          toast.warning(
            failedStep.error
              ? `Server repaired, but needs attention: ${failedStep.error}`
              : 'Server repaired, but DNS/PTR needs attention',
          )
        } else {
          toast.success('Server repaired and provisioning checks passed')
        }
        return
      }

      toast.warning(
        failedStep?.error
          ? `Repair finished with warnings: ${failedStep.error}`
          : 'Repair finished with warnings',
      )
    } catch {
      toast.error('Failed to repair server provisioning')
    }
  }

  const handleDeleteServer = async () => {
    if (!server) return

    try {
      if (isManagedCloudProvider(server.provider)) {
        const result = await deprovisionMailServer.mutateAsync({
          serverId,
          acknowledgeNoRefund: server.provider === 'contabo' ? true : undefined,
        })
        if ('error' in result) {
          toast.error(result.error)
          return
        }
        toast.success('Managed server deprovisioned successfully')
      } else {
        await deleteServer.mutateAsync(serverId)
        toast.success('Server deleted successfully')
      }
      setIsDeleteDialogOpen(false)
      router.push('/dashboard/servers')
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to delete server',
      )
    }
  }

  const handleVerifyDns = async (domainId: string) => {
    try {
      await verifyDns.mutateAsync(domainId)
      toast.success('DNS verification initiated')
    } catch {
      toast.error('Failed to verify DNS')
    }
  }

  const handleProvisionDns = async (domainId: string) => {
    try {
      const result = await provisionDns.mutateAsync({
        domainId,
        updateRegistrarNameservers: true,
      })
      if (result.provisioning.success) {
        await verifyDns.mutateAsync(domainId)
        toast.success('DNS repaired and verification refreshed')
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

  const handleDeleteDomain = async (domainId: string) => {
    if (!confirm('Are you sure you want to delete this domain?')) return
    try {
      await deleteDomain.mutateAsync(domainId)
      setSelectedDomainIds((current) => current.filter((id) => id !== domainId))
      toast.success('Domain deleted')
    } catch {
      toast.error('Failed to delete domain')
    }
  }

  const handleSelectDomain = (domainId: string, selected: boolean) => {
    setSelectedDomainIds((current) =>
      selected
        ? [...new Set([...current, domainId])]
        : current.filter((id) => id !== domainId),
    )
  }

  const handleSelectVisibleDomains = (selected: boolean) => {
    setSelectedDomainIds(selected ? visibleDomainIds : [])
  }

  const handleBulkVerifyDns = async () => {
    if (selectedVisibleDomainIds.length === 0) return

    let verified = 0
    let failed = 0

    await runWithConcurrency(
      selectedVisibleDomainIds,
      BULK_VERIFY_CONCURRENCY,
      async (domainId) => {
        try {
          await verifyDns.mutateAsync(domainId)
          verified += 1
        } catch {
          failed += 1
        }
      },
    )

    if (failed > 0) {
      toast.warning(
        `DNS verification finished: ${verified} checked, ${failed} failed`,
      )
      return
    }

    toast.success(
      `Checked DNS for ${verified} domain${verified === 1 ? '' : 's'}`,
    )
  }

  const handleBulkProvisionDns = async () => {
    if (selectedVisibleDomainIds.length === 0) return

    let repaired = 0
    let warned = 0
    let failed = 0

    await runWithConcurrency(
      selectedVisibleDomainIds,
      BULK_PROVISION_CONCURRENCY,
      async (domainId) => {
        try {
          const result = await provisionDns.mutateAsync({
            domainId,
            updateRegistrarNameservers: true,
          })
          if (result.provisioning.success) {
            try {
              await verifyDns.mutateAsync(domainId)
              repaired += 1
            } catch {
              warned += 1
            }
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
        `DNS provisioning finished: ${repaired} repaired, ${warned} warning${
          warned === 1 ? '' : 's'
        }, ${failed} failed`,
      )
      return
    }

    if (warned > 0) {
      toast.warning(
        `DNS provisioning finished: ${repaired} repaired, ${warned} warning${
          warned === 1 ? '' : 's'
        }`,
      )
      return
    }

    toast.success(
      `Repaired DNS for ${repaired} domain${repaired === 1 ? '' : 's'}`,
    )
  }

  const handleBulkDeleteDomains = async () => {
    if (selectedVisibleDomainIds.length === 0) return
    if (
      !confirm(
        `Delete ${selectedVisibleDomainIds.length} selected domain${
          selectedVisibleDomainIds.length === 1 ? '' : 's'
        }? This will also delete associated mailboxes.`,
      )
    ) {
      return
    }

    try {
      const result = await bulkDomainOperation.mutateAsync({
        action: 'delete',
        domainIds: selectedVisibleDomainIds,
      })
      toast.success(
        `Deleted ${result.updated} domain${result.updated === 1 ? '' : 's'}`,
      )
      setSelectedDomainIds([])
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to delete domains',
      )
    }
  }

  const handleDeleteInbox = async (inboxId: string) => {
    if (!confirm('Are you sure you want to delete this inbox?')) return
    try {
      await deleteInbox.mutateAsync(inboxId)
      toast.success('Inbox deleted')
    } catch {
      toast.error('Failed to delete inbox')
    }
  }

  const handleExportSmartleadCsv = async () => {
    const inboxIds = inboxes?.map((inbox) => inbox.id) ?? []
    if (inboxIds.length === 0) {
      toast.error('No inboxes available to export')
      return
    }

    try {
      const result = await exportSmartleadCsv.mutateAsync({ inboxIds })
      if (result.skipped.length > 0) {
        toast.warning(
          `Exported ${result.exportedCount} inbox${result.exportedCount === 1 ? '' : 'es'}; skipped ${result.skipped.length}`,
        )
      } else {
        toast.success(
          `Exported Smartlead CSV for ${result.exportedCount} inbox${result.exportedCount === 1 ? '' : 'es'}`,
        )
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Failed to export Smartlead CSV',
      )
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 bg-muted rounded"></div>
          <div className="h-64 bg-muted rounded-xl"></div>
        </div>
      </div>
    )
  }

  if (!server) {
    return (
      <div className="mx-auto w-full max-w-7xl py-2 sm:py-4 text-center py-16">
        <Server className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
        <h2 className="text-xl font-semibold text-foreground mb-2">
          Server not found
        </h2>
        <Link
          href="/dashboard/servers"
          className="text-primary hover:underline"
        >
          Back to servers
        </Link>
      </div>
    )
  }

  const domainCount = domains?.length ?? toCount(server.domainCount)
  const inboxCount = inboxes?.length ?? toCount(server.inboxCount)
  const ipCount = toCount(server.ipCount)
  const domainError =
    domainsQuery.error instanceof Error
      ? domainsQuery.error.message
      : 'Failed to load domains'
  const inboxError =
    inboxesQuery.error instanceof Error
      ? inboxesQuery.error.message
      : 'Failed to load inboxes'

  const tabs = [
    { id: 'overview' as Tab, label: 'Overview', icon: Server },
    {
      id: 'domains' as Tab,
      label: 'Domains',
      icon: Globe,
      count: domainCount,
    },
    {
      id: 'inboxes' as Tab,
      label: 'Inboxes',
      icon: Mail,
      count: inboxCount,
    },
    { id: 'settings' as Tab, label: 'Settings', icon: Settings },
  ]
  const isServerWarning =
    server.status === 'warning' || server.status === 'degraded'

  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4">
      <div className="space-y-6">
        <div>
          <Link
            href="/dashboard/servers"
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors mb-4"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to servers
          </Link>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-primary/10 rounded-xl">
                <Server className="h-8 w-8 text-primary" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
                  {server.name}
                </h1>
                <p className="text-muted-foreground">{server.hostname}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={server.status} />
              <button
                onClick={handleTestConnection}
                disabled={testConnection.isPending}
                className="flex items-center gap-2 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${testConnection.isPending ? 'animate-spin' : ''}`}
                />
                Test SMTP
              </button>
              <button
                onClick={handleTestProvisioning}
                disabled={testProvisioning.isPending}
                className="flex items-center gap-2 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${testProvisioning.isPending ? 'animate-spin' : ''}`}
                />
                Test Provisioning
              </button>
              <button
                onClick={handleBootstrap}
                disabled={bootstrapServer.isPending}
                className="flex items-center gap-2 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-50"
              >
                <Wrench
                  className={`h-4 w-4 ${bootstrapServer.isPending ? 'animate-spin' : ''}`}
                />
                Repair
              </button>
            </div>
          </div>
        </div>

        <div className="border-b border-border mb-6">
          <nav className="flex gap-6">
            {tabs.map((tab) => {
              const Icon = tab.icon
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 pb-3 px-1 border-b-2 transition-colors ${
                    activeTab === tab.id
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                  {tab.count !== undefined && (
                    <span className="text-xs bg-muted px-1.5 py-0.5 rounded">
                      {tab.count}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {activeTab === 'overview' && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-card border border-border rounded-xl p-6">
                <h3 className="text-sm font-medium text-muted-foreground mb-4">
                  Server Info
                </h3>
                <dl className="space-y-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      IP Address
                    </dt>
                    <dd className="font-mono text-foreground">
                      {server.ipAddress}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Provider</dt>
                    <dd className="text-foreground">
                      {server.provider || 'Not specified'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Last Checked
                    </dt>
                    <dd className="text-foreground">
                      {server.lastCheckedAt
                        ? new Date(server.lastCheckedAt).toLocaleString()
                        : 'Never'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Nameservers
                    </dt>
                    <dd className="space-y-1 text-foreground">
                      {configuredNameservers.length > 0 ? (
                        <>
                          <div className="flex items-center justify-between gap-3 rounded-md bg-muted/40 px-3 py-2">
                            <p className="text-xs text-muted-foreground">
                              Use these exact authoritative nameservers when you
                              update registrar delegation.
                            </p>
                            <button
                              type="button"
                              onClick={copyAllNameservers}
                              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                              title="Copy all nameservers"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Copy all
                            </button>
                          </div>
                          {configuredNameservers.map((nameserver) => (
                            <div
                              key={nameserver.host}
                              className="group flex items-start justify-between gap-3 rounded-md bg-muted/60 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="font-mono text-xs break-all">
                                  {nameserver.host}
                                </div>
                                {nameserver.ip || nameserver.ipv6 ? (
                                  <div className="mt-1 text-[11px] text-muted-foreground">
                                    {[nameserver.ip, nameserver.ipv6]
                                      .filter(Boolean)
                                      .join(' • ')}
                                  </div>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                onClick={() => copyNameserver(nameserver.host)}
                                className="mt-0.5 shrink-0 rounded-md p-1.5 text-muted-foreground opacity-80 transition-colors hover:bg-muted hover:text-foreground group-hover:opacity-100"
                                title={`Copy ${nameserver.host}`}
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          Platform defaults in use
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="bg-card border border-border rounded-xl p-6">
                <h3 className="text-sm font-medium text-muted-foreground mb-4">
                  Statistics
                </h3>
                <div className="grid grid-cols-3 gap-4">
                  <div className="text-center">
                    <p className="text-2xl font-semibold text-foreground">
                      {domainCount}
                    </p>
                    <p className="text-xs text-muted-foreground">Domains</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-semibold text-foreground">
                      {inboxCount}
                    </p>
                    <p className="text-xs text-muted-foreground">Inboxes</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-semibold text-foreground">
                      {ipCount}
                    </p>
                    <p className="text-xs text-muted-foreground">IPs</p>
                  </div>
                </div>
              </div>

              <div className="bg-card border border-border rounded-xl p-6">
                <h3 className="text-sm font-medium text-muted-foreground mb-4">
                  Provisioning Workflow
                </h3>
                <p className="mb-4 text-sm text-muted-foreground">
                  Use these in order. Review DNS and domain state in the Domains
                  tab, then create inboxes once delegation is ready.
                </p>
                <div className="space-y-3">
                  <button
                    onClick={() => setIsBulkDomainImportOpen(true)}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
                  >
                    <Upload className="h-4 w-4" />
                    Step 1: Import Domains
                  </button>
                  <p className="px-1 text-xs text-muted-foreground">
                    Queue one or many domains for DNS provisioning on this
                    server.
                  </p>
                  <button
                    onClick={() => openBulkInboxImport()}
                    disabled={verifiedDomains.length === 0}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Mail className="h-4 w-4" />
                    Step 2: Generate Inboxes
                  </button>
                  <p className="px-1 text-xs text-muted-foreground">
                    Create mailbox patterns for the verified domains on this
                    server.
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab('domains')}
                      className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      Review Domains Tab
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('inboxes')}
                      className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      Review Inboxes Tab
                    </button>
                  </div>
                  <div className="border-t border-border pt-3">
                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      One-off Actions
                    </p>
                    <div className="space-y-2">
                      <button
                        onClick={() => setIsAddDomainOpen(true)}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                        Add One Domain
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {server.errorMessage && (
              <div
                className={`mt-6 rounded-xl border p-6 ${
                  isServerWarning
                    ? 'border-amber-200 bg-amber-50'
                    : 'border-destructive/20 bg-destructive/5'
                }`}
              >
                <h3
                  className={`font-semibold ${
                    isServerWarning ? 'text-amber-800' : 'text-destructive'
                  }`}
                >
                  {isServerWarning
                    ? 'Last Stored Warning'
                    : 'Last Stored Error'}
                </h3>
                <p
                  className={`mt-2 text-sm font-mono break-words ${
                    isServerWarning ? 'text-amber-800' : 'text-destructive'
                  }`}
                >
                  {server.errorMessage}
                </p>
              </div>
            )}
          </>
        )}

        {activeTab === 'overview' && connectionResult && (
          <div className="mt-6 rounded-xl border border-border bg-card p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-semibold text-foreground">SMTP Health</h3>
                <p className="text-sm text-muted-foreground">
                  Last manual SMTP test
                </p>
              </div>
              <StatusBadge status={connectionResultStatus(connectionResult)} />
            </div>
            {connectionResult.connected ? (
              <p className="text-sm text-foreground">
                Connected successfully
                {connectionResult.responseTime
                  ? ` in ${connectionResult.responseTime}ms`
                  : ''}
                .
              </p>
            ) : (
              <p
                className={`text-sm ${
                  connectionResult.provisioningCanContinue
                    ? 'text-amber-700'
                    : 'text-destructive'
                }`}
              >
                {summarizeConnectionFailure(connectionResult)}
              </p>
            )}
          </div>
        )}

        {activeTab === 'overview' && provisioningResult && (
          <div className="mt-6 rounded-xl border border-border bg-card p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-semibold text-foreground">
                  Provisioning Health
                </h3>
                <p className="text-sm text-muted-foreground">
                  SSH target {provisioningResult.target.host}:
                  {provisioningResult.target.port}
                </p>
              </div>
              <StatusBadge
                status={provisioningResult.success ? 'connected' : 'error'}
              />
            </div>
            <div className="space-y-3">
              {provisioningResult.steps.map((step) => (
                <div
                  key={step.step}
                  className="flex items-start justify-between gap-4 rounded-lg border border-border p-3"
                >
                  <div>
                    <p className="font-medium text-foreground">
                      {step.step.replaceAll('_', ' ')}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {step.detail || step.error}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium ${step.success ? 'text-green-600' : 'text-red-600'}`}
                  >
                    {step.success ? 'OK' : 'Failed'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'overview' && (
          <div className="mt-6 rounded-xl border border-border bg-card p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-semibold text-foreground">
                  Recent Diagnostics
                </h3>
                <p className="text-sm text-muted-foreground">
                  SMTP and provisioning test history for this server
                </p>
              </div>
              <Link
                href="/dashboard/logs"
                className="text-sm text-primary hover:underline"
              >
                View all logs
              </Link>
            </div>
            <ServerLogsList
              logs={recentServerLogs}
              isLoading={serverLogsQuery.isLoading}
              serverLabels={{ [server.id]: server.name }}
              onSelectLog={(log) => setSelectedLog({ type: 'server', log })}
            />
          </div>
        )}

        {activeTab === 'domains' && (
          <div className="bg-card border border-border rounded-xl">
            <div className="p-4 border-b border-border flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h3 className="font-semibold text-foreground">Domains</h3>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {domainFilters.map((filter) => (
                    <button
                      key={filter.id}
                      type="button"
                      onClick={() => {
                        setDomainStatusFilter(filter.id)
                        setSelectedDomainIds([])
                      }}
                      className={`inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors ${
                        domainStatusFilter === filter.id
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {filter.label}
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          domainStatusFilter === filter.id
                            ? 'bg-primary-foreground/20 text-primary-foreground'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {filter.count}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyVerifiedDomains}
                  disabled={verifiedDomains.length === 0}
                  className="flex items-center gap-2 px-3 py-1.5 text-sm border border-border rounded-lg hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Copy className="h-4 w-4" />
                  Copy verified
                </button>
                <button
                  type="button"
                  onClick={() => openBulkInboxImport()}
                  disabled={verifiedDomains.length === 0}
                  className="flex items-center gap-2 px-3 py-1.5 text-sm border border-border rounded-lg hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Mail className="h-4 w-4" />
                  Generate inboxes
                </button>
                <button
                  onClick={() => setIsBulkDomainImportOpen(true)}
                  className="flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
                >
                  <Upload className="h-4 w-4" />
                  Import domains
                </button>
                <button
                  onClick={() => setIsAddDomainOpen(true)}
                  className="flex items-center gap-2 px-3 py-1.5 text-sm border border-border rounded-lg hover:bg-muted transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  Add one
                </button>
              </div>
            </div>
            {selectedVisibleDomainIds.length > 0 && (
              <div className="border-b border-border bg-muted/20 px-4 py-3">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <p className="text-sm font-medium text-foreground">
                    {selectedVisibleDomainIds.length} selected
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openBulkInboxImport(selectedVerifiedDomainIds)
                      }
                      disabled={selectedVerifiedDomainIds.length === 0}
                      className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Mail className="h-4 w-4" />
                      Generate inboxes
                      {selectedVerifiedDomainIds.length > 0 && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                          {selectedVerifiedDomainIds.length}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkVerifyDns}
                      disabled={isBulkDomainActionPending}
                      className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${verifyDns.isPending ? 'animate-spin' : ''}`}
                      />
                      Verify DNS
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkProvisionDns}
                      disabled={isBulkDomainActionPending}
                      className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Wrench
                        className={`h-4 w-4 ${provisionDns.isPending ? 'animate-spin' : ''}`}
                      />
                      Provision/repair
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkDeleteDomains}
                      disabled={isBulkDomainActionPending}
                      className="inline-flex h-9 items-center gap-2 rounded-lg border border-destructive/30 px-3 text-sm text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDomainIds([])}
                      className="h-9 px-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              </div>
            )}
            {domainsQuery.isLoading ? (
              <div className="p-8 text-center text-muted-foreground">
                Loading domains...
              </div>
            ) : domainsQuery.isError ? (
              <div className="p-8 text-center">
                <XCircle className="h-8 w-8 text-destructive mx-auto mb-2" />
                <p className="font-medium text-foreground">
                  Domains could not load
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {domainError}
                </p>
                <button
                  onClick={() => domainsQuery.refetch()}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry
                </button>
              </div>
            ) : domains && domains.length > 0 ? (
              filteredDomains.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px]">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="w-10 text-left py-2 px-4">
                          <input
                            type="checkbox"
                            checked={allVisibleDomainsSelected}
                            onChange={(event) =>
                              handleSelectVisibleDomains(event.target.checked)
                            }
                            aria-label="Select all visible domains"
                            className="rounded border-border"
                          />
                        </th>
                        <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">
                          Domain
                        </th>
                        <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">
                          Status
                        </th>
                        <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">
                          DNS Records
                        </th>
                        <th className="text-center py-2 px-4 text-xs font-medium text-muted-foreground">
                          Inboxes
                        </th>
                        <th className="text-right py-2 px-4 text-xs font-medium text-muted-foreground">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDomains.map((domain) => (
                        <DomainRow
                          key={domain.id}
                          domain={domain}
                          selected={selectedDomainIds.includes(domain.id)}
                          onSelect={handleSelectDomain}
                          onViewDns={setSelectedDnsDomain}
                          onVerify={handleVerifyDns}
                          onProvision={handleProvisionDns}
                          onDelete={handleDeleteDomain}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-8 text-center">
                  <Globe className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                  <p className="font-medium text-foreground">
                    No {domainStatusFilter} domains
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Switch filters to review a different DNS state.
                  </p>
                </div>
              )
            ) : (
              <div className="p-8 text-center">
                <Globe className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-muted-foreground">No domains yet</p>
                <button
                  onClick={() => setIsBulkDomainImportOpen(true)}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90"
                >
                  <Upload className="h-4 w-4" />
                  Import domains
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'inboxes' && (
          <div className="bg-card border border-border rounded-xl">
            <div className="p-4 border-b border-border flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="font-semibold text-foreground">Inboxes</h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => openBulkInboxImport()}
                  disabled={verifiedDomains.length === 0}
                  className="flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Mail className="h-4 w-4" />
                  Generate inboxes
                </button>
                <button
                  onClick={handleExportSmartleadCsv}
                  disabled={
                    exportSmartleadCsv.isPending ||
                    !inboxes ||
                    inboxes.length === 0
                  }
                  className="flex items-center gap-2 px-3 py-1.5 text-sm border border-border rounded-lg hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  title="Export every inbox on this server in Smartlead CSV format"
                >
                  {exportSmartleadCsv.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {exportSmartleadCsv.isPending
                    ? 'Checking SMTP/IMAP...'
                    : 'Export Smartlead CSV'}
                </button>
              </div>
            </div>
            {exportSmartleadCsv.isPending && (
              <div className="border-b border-border bg-muted/20 px-4 py-3">
                <div className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-2">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">
                      Checking SMTP/IMAP before export
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Testing and repairing credentials for{' '}
                      {inboxes?.length ?? 0} inbox
                      {(inboxes?.length ?? 0) === 1 ? '' : 'es'}. The download
                      starts only after every inbox passes.
                    </p>
                  </div>
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                    <div className="h-full w-1/2 animate-pulse rounded-r-full bg-primary" />
                  </div>
                </div>
              </div>
            )}
            {inboxesQuery.isLoading ? (
              <div className="p-8 text-center text-muted-foreground">
                Loading inboxes...
              </div>
            ) : inboxesQuery.isError ? (
              <div className="p-8 text-center">
                <XCircle className="h-8 w-8 text-destructive mx-auto mb-2" />
                <p className="font-medium text-foreground">
                  Inboxes could not load
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {inboxError}
                </p>
                <button
                  onClick={() => inboxesQuery.refetch()}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry
                </button>
              </div>
            ) : inboxes && inboxes.length > 0 ? (
              <table className="w-full">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">
                      Email
                    </th>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">
                      Domain
                    </th>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">
                      Status
                    </th>
                    <th className="text-right py-2 px-4 text-xs font-medium text-muted-foreground">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {inboxes.map((inbox) => (
                    <InboxRow
                      key={inbox.id}
                      inbox={inbox}
                      onDelete={handleDeleteInbox}
                    />
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center">
                <Mail className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-muted-foreground">No inboxes yet</p>
                <button
                  onClick={() => openBulkInboxImport()}
                  disabled={verifiedDomains.length === 0}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Mail className="h-4 w-4" />
                  Generate inboxes
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="bg-card border border-border rounded-xl p-6">
            <h3 className="font-semibold text-foreground mb-6">
              Server Settings
            </h3>

            <div className="space-y-6">
              <div className="border-b border-border pb-6">
                <h4 className="text-sm font-medium text-foreground mb-4">
                  SMTP Configuration
                </h4>
                {(() => {
                  const smtpConfig =
                    typeof server.smtpConfig === 'string'
                      ? JSON.parse(server.smtpConfig)
                      : server.smtpConfig
                  return (
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="text-muted-foreground">Host:</span>
                        <span className="ml-2 font-mono text-foreground">
                          {smtpConfig?.host || server.hostname}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Port:</span>
                        <span className="ml-2 font-mono text-foreground">
                          {smtpConfig?.port || 587}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Auth:</span>
                        <span className="ml-2 text-foreground">
                          Per-inbox SMTP credentials are generated during
                          mailbox provisioning
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Security:</span>
                        <span className="ml-2 text-foreground">
                          {smtpConfig?.secure
                            ? 'SSL/TLS'
                            : smtpConfig?.tls
                              ? 'STARTTLS'
                              : 'None'}
                        </span>
                      </div>
                    </div>
                  )
                })()}
              </div>

              {server.imapConfig && (
                <div className="border-b border-border pb-6">
                  <h4 className="text-sm font-medium text-foreground mb-4">
                    IMAP Configuration
                  </h4>
                  {(() => {
                    const imapConfig =
                      typeof server.imapConfig === 'string'
                        ? JSON.parse(server.imapConfig)
                        : server.imapConfig
                    return (
                      <div className="grid grid-cols-2 gap-4 text-sm">
                        <div>
                          <span className="text-muted-foreground">Host:</span>
                          <span className="ml-2 font-mono text-foreground">
                            {imapConfig?.host || server.hostname}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Port:</span>
                          <span className="ml-2 font-mono text-foreground">
                            {imapConfig?.port || 993}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">
                            Username:
                          </span>
                          <span className="ml-2 font-mono text-foreground">
                            {imapConfig?.username || 'Not set'}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">
                            Security:
                          </span>
                          <span className="ml-2 text-foreground">
                            {imapConfig?.secure
                              ? 'SSL/TLS'
                              : imapConfig?.tls
                                ? 'STARTTLS'
                                : 'None'}
                          </span>
                        </div>
                      </div>
                    )
                  })()}
                </div>
              )}

              <div className="border-b border-border pb-6">
                <h4 className="text-sm font-medium text-foreground mb-4">
                  Client Assignment
                </h4>
                <div className="space-y-3">
                  <select
                    value={effectiveClientId}
                    onChange={(event) =>
                      setSelectedClientId(event.target.value)
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value="">No default client</option>
                    {clients?.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    New domains and inboxes inherit this client unless you
                    override them during creation or import.
                  </p>
                  <div className="flex gap-2">
                    <button
                      disabled={updateServer.isPending}
                      onClick={async () => {
                        try {
                          await updateServer.mutateAsync({
                            serverId,
                            data: { clientId: effectiveClientId || null },
                          })
                          toast.success('Client assignment saved')
                        } catch (error) {
                          toast.error(
                            error instanceof Error
                              ? error.message
                              : 'Failed to save client assignment',
                          )
                        }
                      }}
                      className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-50"
                    >
                      {updateServer.isPending ? 'Saving...' : 'Save'}
                    </button>
                    {effectiveClientId && (
                      <button
                        disabled={updateServer.isPending}
                        onClick={async () => {
                          try {
                            await updateServer.mutateAsync({
                              serverId,
                              data: { clientId: null },
                            })
                            setSelectedClientId('')
                            toast.success('Client assignment cleared')
                          } catch (error) {
                            toast.error(
                              error instanceof Error
                                ? error.message
                                : 'Failed to clear client assignment',
                            )
                          }
                        }}
                        className="px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted disabled:opacity-50"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="border-b border-border pb-6">
                <div className="flex items-center justify-between mb-4">
                  <h4 className="text-sm font-medium text-foreground">
                    SSH Provisioning
                  </h4>
                  <button
                    onClick={() => {
                      if (!editingSsh) {
                        const cfg = parseServerSshConfig(server.sshConfig)
                        setSshForm({
                          host: cfg?.host ?? '',
                          port: cfg?.port ?? 22,
                          pdnsApiKey: cfg?.pdnsApiKey ?? '',
                          mailboxAddCommand: cfg?.mailboxAddCommand ?? '',
                          mailboxRemoveCommand: cfg?.mailboxRemoveCommand ?? '',
                          nameservers:
                            cfg?.nameservers && cfg.nameservers.length > 0
                              ? cfg.nameservers.map((nameserver) => ({
                                  host: nameserver.host,
                                  ip: nameserver.ip ?? '',
                                }))
                              : [
                                  { host: '', ip: '' },
                                  { host: '', ip: '' },
                                ],
                        })
                      }
                      setEditingSsh(!editingSsh)
                    }}
                    className="text-xs text-primary hover:underline"
                  >
                    {editingSsh
                      ? 'Cancel'
                      : server.sshConfig
                        ? 'Edit'
                        : 'Configure'}
                  </button>
                </div>
                {editingSsh ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">
                          SSH Host (optional)
                        </label>
                        <input
                          type="text"
                          placeholder={server.hostname}
                          value={sshForm.host}
                          onChange={(e) =>
                            setSshForm((p) => ({ ...p, host: e.target.value }))
                          }
                          className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">
                          SSH Port
                        </label>
                        <input
                          type="number"
                          value={sshForm.port}
                          onChange={(e) =>
                            setSshForm((p) => ({
                              ...p,
                              port: Number(e.target.value),
                            }))
                          }
                          className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3">
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">
                          Legacy PowerDNS API key override (optional)
                        </label>
                        <input
                          type="password"
                          placeholder="Only used when shared DNS targets are not configured"
                          value={sshForm.pdnsApiKey}
                          onChange={(e) =>
                            setSshForm((p) => ({
                              ...p,
                              pdnsApiKey: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3">
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">
                          Mailbox add command (optional)
                        </label>
                        <input
                          type="text"
                          placeholder="/usr/local/bin/dovecot-add-mailbox"
                          value={sshForm.mailboxAddCommand}
                          onChange={(e) =>
                            setSshForm((p) => ({
                              ...p,
                              mailboxAddCommand: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">
                          Mailbox remove command (optional)
                        </label>
                        <input
                          type="text"
                          placeholder="/usr/local/bin/dovecot-remove-mailbox"
                          value={sshForm.mailboxRemoveCommand}
                          onChange={(e) =>
                            setSshForm((p) => ({
                              ...p,
                              mailboxRemoveCommand: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                        <p className="mt-1 text-xs text-muted-foreground">
                          Use this if your provisioning scripts live outside the
                          default PATH or under a custom wrapper.
                        </p>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="block text-xs text-muted-foreground mb-1">
                            Advertised nameservers
                          </label>
                          <p className="text-xs text-muted-foreground">
                            These hostnames are written into DNS zones. They
                            should resolve to the shared authoritative DNS
                            layer, not this mail VPS unless it also serves DNS.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setSshForm((current) => ({
                              ...current,
                              nameservers: [
                                ...current.nameservers,
                                { host: '', ip: '' },
                              ],
                            }))
                          }
                          className="text-xs text-primary hover:underline"
                        >
                          Add nameserver
                        </button>
                      </div>

                      <div className="space-y-2">
                        {sshForm.nameservers.map((nameserver, index) => (
                          <div
                            key={`${index}-${nameserver.host}`}
                            className="grid grid-cols-[1fr_1fr_auto] gap-2"
                          >
                            <input
                              type="text"
                              placeholder={`ns${index + 1}.example.com`}
                              value={nameserver.host}
                              onChange={(event) =>
                                setSshForm((current) => ({
                                  ...current,
                                  nameservers: current.nameservers.map(
                                    (row, rowIndex) =>
                                      rowIndex === index
                                        ? { ...row, host: event.target.value }
                                        : row,
                                  ),
                                }))
                              }
                              className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                            <input
                              type="text"
                              placeholder={server.ipAddress}
                              value={nameserver.ip}
                              onChange={(event) =>
                                setSshForm((current) => ({
                                  ...current,
                                  nameservers: current.nameservers.map(
                                    (row, rowIndex) =>
                                      rowIndex === index
                                        ? { ...row, ip: event.target.value }
                                        : row,
                                  ),
                                }))
                              }
                              className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setSshForm((current) => ({
                                  ...current,
                                  nameservers:
                                    current.nameservers.length > 1
                                      ? current.nameservers.filter(
                                          (_, rowIndex) => rowIndex !== index,
                                        )
                                      : [{ host: '', ip: '' }],
                                }))
                              }
                              className="px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        disabled={updateServer.isPending}
                        onClick={async () => {
                          try {
                            await updateServer.mutateAsync({
                              serverId,
                              data: {
                                sshConfig: {
                                  ...(sshForm.host
                                    ? { host: sshForm.host }
                                    : {}),
                                  port: sshForm.port,
                                  ...(sshForm.pdnsApiKey.trim()
                                    ? {
                                        pdnsApiKey: sshForm.pdnsApiKey.trim(),
                                      }
                                    : {}),
                                  ...(sshForm.mailboxAddCommand.trim()
                                    ? {
                                        mailboxAddCommand:
                                          sshForm.mailboxAddCommand.trim(),
                                      }
                                    : {}),
                                  ...(sshForm.mailboxRemoveCommand.trim()
                                    ? {
                                        mailboxRemoveCommand:
                                          sshForm.mailboxRemoveCommand.trim(),
                                      }
                                    : {}),
                                  nameservers: sshForm.nameservers
                                    .filter((nameserver) =>
                                      nameserver.host.trim(),
                                    )
                                    .map((nameserver) => ({
                                      host: nameserver.host.trim(),
                                      ...(nameserver.ip.trim()
                                        ? { ip: nameserver.ip.trim() }
                                        : {}),
                                    })),
                                },
                              },
                            })
                            toast.success('SSH config saved')
                            setEditingSsh(false)
                          } catch {
                            toast.error('Failed to save SSH config')
                          }
                        }}
                        className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-50"
                      >
                        {updateServer.isPending ? 'Saving...' : 'Save'}
                      </button>
                      {server.sshConfig && (
                        <button
                          disabled={updateServer.isPending}
                          onClick={async () => {
                            try {
                              await updateServer.mutateAsync({
                                serverId,
                                data: { sshConfig: null },
                              })
                              toast.success('SSH provisioning disabled')
                              setEditingSsh(false)
                            } catch {
                              toast.error('Failed to update server')
                            }
                          }}
                          className="px-3 py-1.5 text-xs border border-destructive text-destructive rounded-lg hover:bg-destructive/10 disabled:opacity-50"
                        >
                          Disable
                        </button>
                      )}
                    </div>
                  </div>
                ) : server.sshConfig ? (
                  <div className="space-y-3 text-sm">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <span className="text-muted-foreground">Host:</span>
                        <span className="ml-2 font-mono text-foreground">
                          {sshConfig?.host ||
                            server.ipAddress ||
                            server.hostname}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Port:</span>
                        <span className="ml-2 font-mono text-foreground">
                          {sshConfig?.port ?? 22}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">
                          Legacy DNS key:
                        </span>
                        <span className="ml-2 text-foreground">
                          {sshConfig?.pdnsApiKey
                            ? 'Custom override set'
                            : 'Using shared DNS defaults'}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">
                          Mailbox add:
                        </span>
                        <span className="ml-2 font-mono text-foreground break-all">
                          {sshConfig?.mailboxAddCommand ??
                            'Auto-detect default command'}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">
                          Mailbox remove:
                        </span>
                        <span className="ml-2 font-mono text-foreground break-all">
                          {sshConfig?.mailboxRemoveCommand ??
                            'Auto-detect default command'}
                        </span>
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">
                        Nameservers:
                      </span>
                      <div className="mt-2 space-y-1">
                        {configuredNameservers.length > 0 ? (
                          configuredNameservers.map((nameserver) => (
                            <div
                              key={nameserver.host}
                              className="font-mono text-foreground"
                            >
                              {nameserver.host}
                              {nameserver.ip ? ` (${nameserver.ip})` : ''}
                            </div>
                          ))
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            Platform defaults will be used until nameservers are
                            configured.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Not configured — SSH provisioning disabled.
                  </p>
                )}
              </div>

              {server.errorMessage && (
                <div className="border-b border-border pb-6">
                  <h4
                    className={`text-sm font-medium mb-4 ${
                      isServerWarning ? 'text-amber-800' : 'text-destructive'
                    }`}
                  >
                    {isServerWarning ? 'Last Warning' : 'Last Error'}
                  </h4>
                  <p
                    className={`text-sm p-3 rounded-lg font-mono ${
                      isServerWarning
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-destructive/10 text-destructive'
                    }`}
                  >
                    {server.errorMessage}
                  </p>
                </div>
              )}

              <div className="pt-4">
                <h4 className="text-sm font-medium text-destructive mb-4">
                  Danger Zone
                </h4>
                {isManagedCloudProvider(server.provider) ? (
                  <p className="mb-3 text-xs text-muted-foreground">
                    Managed cloud servers use a full deprovision flow. Remove
                    all domains and inboxes first, then tear down the live VPS,
                    helper DNS, and inventory together.
                  </p>
                ) : null}
                <button
                  onClick={() => setIsDeleteDialogOpen(true)}
                  disabled={
                    deleteServer.isPending || deprovisionMailServer.isPending
                  }
                  className="flex items-center gap-2 px-4 py-2 text-sm border border-destructive text-destructive rounded-lg hover:bg-destructive/10 transition-colors disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {deprovisionMailServer.isPending || deleteServer.isPending
                    ? isManagedCloudProvider(server.provider)
                      ? 'Deprovisioning...'
                      : 'Deleting...'
                    : isManagedCloudProvider(server.provider)
                      ? 'Deprovision Server'
                      : 'Delete Server'}
                </button>
              </div>
            </div>
          </div>
        )}

        <AddDomainModal
          key={`server-${serverId}-domain-${server.clientId ?? 'none'}`}
          isOpen={isAddDomainOpen}
          onClose={() => setIsAddDomainOpen(false)}
          serverId={serverId}
          clientId={server.clientId ?? undefined}
        />

        <BulkImportDomainsModal
          key={`server-${serverId}-bulk-domain-${server.clientId ?? 'none'}`}
          isOpen={isBulkDomainImportOpen}
          onClose={() => setIsBulkDomainImportOpen(false)}
          serverId={serverId}
          clientId={server.clientId ?? undefined}
        />

        <BulkImportInboxesModal
          key={`server-${serverId}-bulk-inbox-${server.clientId ?? 'none'}`}
          isOpen={isBulkInboxImportOpen}
          onOpen={() => setIsBulkInboxImportOpen(true)}
          onClose={closeBulkInboxImport}
          serverId={serverId}
          clientId={server.clientId ?? undefined}
          domainOptions={domains}
          existingInboxes={inboxes}
          initialDomainIds={bulkInboxDomainIds}
        />

        <LogDetailModal
          isOpen={!!selectedLog}
          onClose={() => setSelectedLog(null)}
          logData={selectedLog}
        />

        <ServerDeleteConfirmModal
          isOpen={isDeleteDialogOpen && Boolean(server)}
          onClose={() => setIsDeleteDialogOpen(false)}
          servers={server ? [server] : []}
          isPending={deleteServer.isPending || deprovisionMailServer.isPending}
          onConfirm={async () => {
            await handleDeleteServer()
          }}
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
