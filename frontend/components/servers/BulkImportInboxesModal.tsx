'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Upload,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Plus,
  X,
  Mail,
  Activity,
  Eye,
} from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  useServers,
  type BulkInboxImportSummary,
  type BulkInboxImportDomainResult,
  type BulkInboxImportAttempt,
  type Domain,
  type Inbox,
} from '@/hooks/api/useServers'
import { useActiveOrganization } from '@/lib/auth-client'
import { post } from '@/lib/api'
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config'
import { getDomainDnsStatusSummary } from '@/lib/domain-dns-status'
import { toast } from 'sonner'

interface BulkImportInboxesModalProps {
  isOpen: boolean
  onClose: () => void
  onOpen?: () => void
  serverId?: string
  clientId?: string
  domainOptions?: Domain[]
  existingInboxes?: Inbox[]
  initialDomainIds?: string[]
}

type BulkImportMode = 'standard' | 'csv'

type InboxNameField = {
  id: string
  firstName: string
  lastName: string
}

const MAX_INBOX_NAMES = 4
const INBOX_IMPORT_BATCH_SIZE = 1
const INBOX_IMPORT_BATCH_CONCURRENCY = 3
const INBOX_IMPORT_BATCH_RETRIES = 2
const INITIAL_INBOX_NAMES: InboxNameField[] = [
  { id: 'inbox-name-1', firstName: 'firstname', lastName: 'lastname' },
]

type InboxImportRequest = {
  domains?: string
  csvContent?: string
  serverId?: string
  clientId?: string
  primaryDomain?: string
  inboxNames?: Array<{
    firstName: string
    lastName: string
  }>
}

type InboxImportProgressBatch = {
  batchNumber: number
  domains: string[]
  attempt: number
}

type InboxImportProgress = {
  totalBatches: number
  totalDomains: number
  plannedInboxes: number
  completedBatches: number
  activeBatches: InboxImportProgressBatch[]
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<void>,
) {
  let nextIndex = 0
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const itemIndex = nextIndex
        nextIndex += 1
        await task(items[itemIndex], itemIndex)
      }
    },
  )

  await Promise.all(workers)
}

function queryKeyStartsWith(
  queryKey: readonly unknown[],
  prefix: readonly unknown[],
) {
  return prefix.every((value, index) => queryKey[index] === value)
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

function createEmptyImportSummary(): BulkInboxImportSummary {
  return {
    success: true,
    domains: {
      created: 0,
      skipped: 0,
      failed: 0,
    },
    inboxes: {
      created: 0,
      skipped: 0,
      failed: 0,
    },
    results: [],
  }
}

function cloneImportSummary(
  summary: BulkInboxImportSummary,
): BulkInboxImportSummary {
  return {
    success: summary.success,
    domains: { ...summary.domains },
    inboxes: { ...summary.inboxes },
    results: [...summary.results],
  }
}

function mergeImportSummary(
  target: BulkInboxImportSummary,
  source: BulkInboxImportSummary,
) {
  target.success = target.success && source.success
  target.domains.created += source.domains.created
  target.domains.skipped += source.domains.skipped
  target.domains.failed += source.domains.failed
  target.inboxes.created += source.inboxes.created
  target.inboxes.skipped += source.inboxes.skipped
  target.inboxes.failed += source.inboxes.failed
  target.results.push(...source.results)
}

function failedBatchSummary(
  domains: string[],
  detail: string,
): BulkInboxImportSummary {
  return {
    success: false,
    domains: {
      created: 0,
      skipped: 0,
      failed: domains.length,
    },
    inboxes: {
      created: 0,
      skipped: 0,
      failed: 0,
    },
    results: domains.map((domain) => ({
      domain,
      status: 'failed',
      detail,
    })),
  }
}

function DnsRecordRow({
  label,
  type,
  host,
  value,
}: {
  label: string
  type: string
  host: string
  value: string
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="grid grid-cols-[80px_60px_1fr_1fr_28px] items-center gap-2 text-xs">
      <span className="font-medium text-muted-foreground">{label}</span>
      <span className="rounded bg-muted px-1.5 py-0.5 text-center font-mono text-muted-foreground">
        {type}
      </span>
      <span className="truncate font-mono text-foreground">{host}</span>
      <span className="truncate font-mono text-foreground">{value}</span>
      <button
        type="button"
        onClick={handleCopy}
        className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground"
      >
        {copied ? (
          <Check className="h-3 w-3 text-green-600" />
        ) : (
          <Copy className="h-3 w-3" />
        )}
      </button>
    </div>
  )
}

function sanitizeLocalPartSegment(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toLowerCase()
}

function buildPreviewLocalParts(
  names: Array<{ firstName: string; lastName: string }>,
) {
  const identities = names
    .map((name) => ({
      firstName: sanitizeLocalPartSegment(name.firstName),
      lastName: sanitizeLocalPartSegment(name.lastName),
    }))
    .filter((name) => name.firstName && name.lastName)

  if (identities.length === 0) return []

  const builders = [
    (identity: (typeof identities)[number]) =>
      `${identity.firstName.slice(0, 1)}${identity.lastName}`,
    (identity: (typeof identities)[number]) =>
      [identity.firstName, identity.lastName].filter(Boolean).join('.'),
    (identity: (typeof identities)[number]) => identity.firstName,
    (identity: (typeof identities)[number]) =>
      `${identity.firstName}${identity.lastName}`,
  ]

  const localParts = builders
    .map((build, index) => build(identities[index % identities.length]))
    .filter(Boolean)

  return Array.from(new Set(localParts))
}

function DomainResultCard({ result }: { result: BulkInboxImportDomainResult }) {
  const [expanded, setExpanded] = useState(false)
  const hasInboxFailures = (result.inboxes?.failed ?? 0) > 0
  const publicDnsVerified = result.publicDnsVerified === true
  const hasDnsSteps = Boolean(result.dnsSteps?.length)
  const dnsOk = result.dnsSteps?.every((step) => step.success) ?? false

  const statusIcon =
    result.status === 'failed' || hasInboxFailures ? (
      <XCircle className="h-4 w-4 text-red-500" />
    ) : publicDnsVerified ? (
      <CheckCircle2 className="h-4 w-4 text-green-600" />
    ) : (
      <AlertTriangle className="h-4 w-4 text-amber-500" />
    )
  const dnsBadgeTone = publicDnsVerified
    ? 'bg-green-100 text-green-700'
    : hasDnsSteps && !dnsOk
      ? 'bg-amber-100 text-amber-700'
      : 'bg-sky-100 text-sky-700'
  const dnsBadgeLabel = publicDnsVerified
    ? 'DNS ready'
    : hasDnsSteps && !dnsOk
      ? 'DNS warnings'
      : 'Waiting for delegation'

  return (
    <div className="rounded-lg border border-border">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/30"
      >
        {statusIcon}
        <span className="min-w-0 flex-1">
          <span className="font-medium text-foreground">{result.domain}</span>
          {result.inboxes && (
            <span className="ml-2 text-xs text-muted-foreground">
              {result.inboxes.created} new
              {result.inboxes.created !== 1 ? ' inboxes' : ' inbox'}
              {result.inboxes.skipped > 0 &&
                `, ${result.inboxes.skipped} already existed`}
              {result.inboxes.failed > 0 && `, ${result.inboxes.failed} failed`}
            </span>
          )}
        </span>
        {result.dnsRecords && (
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${dnsBadgeTone}`}
          >
            {dnsBadgeLabel}
          </span>
        )}
        {expanded ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-border px-3 py-3">
          <p className="text-xs text-muted-foreground">{result.detail}</p>

          {result.inboxes?.results && result.inboxes.results.length > 0 ? (
            <div className="space-y-1">
              <p className="text-xs font-medium text-foreground">
                Inbox Attempts
              </p>
              <div className="space-y-1">
                {result.inboxes.results.map((inbox, index) => (
                  <div
                    key={`${inbox.email ?? result.domain}-${index}`}
                    className="rounded bg-muted/30 px-2 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      {inbox.status === 'created' ? (
                        <CheckCircle2 className="h-3 w-3 text-green-600" />
                      ) : inbox.status === 'skipped' ? (
                        <AlertTriangle className="h-3 w-3 text-amber-500" />
                      ) : (
                        <XCircle className="h-3 w-3 text-red-500" />
                      )}
                      <span className="font-mono text-foreground">
                        {inbox.email ?? result.domain}
                      </span>
                    </div>
                    <p className="mt-1 pl-5 text-muted-foreground">
                      {inbox.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : result.inboxes && result.inboxes.emails.length > 0 ? (
            <div className="space-y-1">
              <p className="text-xs font-medium text-foreground">Inboxes</p>
              <div className="flex flex-wrap gap-1.5">
                {result.inboxes.emails.map((email) => (
                  <span
                    key={email}
                    className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground"
                  >
                    {email}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {result.dnsRecords && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-foreground">DNS Records</p>
              <div className="space-y-1 rounded-lg bg-muted/30 p-2">
                {result.dnsRecords.a && (
                  <DnsRecordRow
                    label="A"
                    type="A"
                    host={result.dnsRecords.a.host}
                    value={result.dnsRecords.a.value}
                  />
                )}
                {result.dnsRecords.aaaa?.values?.map((value) => (
                  <DnsRecordRow
                    key={value}
                    label="AAAA"
                    type="AAAA"
                    host={result.dnsRecords?.aaaa?.host ?? result.domain}
                    value={value}
                  />
                ))}
                {result.dnsRecords.mx.map((mx) => (
                  <DnsRecordRow
                    key={mx.host}
                    label="MX"
                    type="MX"
                    host={result.domain}
                    value={`${mx.priority} ${mx.host}`}
                  />
                ))}
                {result.dnsRecords.spf && (
                  <DnsRecordRow
                    label="SPF"
                    type="TXT"
                    host={result.domain}
                    value={result.dnsRecords.spf}
                  />
                )}
                {result.dnsRecords.dkim && (
                  <DnsRecordRow
                    label="DKIM"
                    type="TXT"
                    host={`${result.dnsRecords.dkim.host}.${result.domain}`}
                    value={`v=DKIM1; k=rsa; p=${result.dnsRecords.dkim.publicKey.slice(0, 40)}...`}
                  />
                )}
                {result.dnsRecords.dmarc && (
                  <DnsRecordRow
                    label="DMARC"
                    type="TXT"
                    host={`_dmarc.${result.domain}`}
                    value={result.dnsRecords.dmarc}
                  />
                )}
                {result.dnsRecords.urlForwarding && (
                  <DnsRecordRow
                    label="Forward"
                    type={
                      result.dnsRecords.urlForwarding.dnsTarget?.type ?? 'URL'
                    }
                    host={result.dnsRecords.urlForwarding.hosts.join(', ')}
                    value={result.dnsRecords.urlForwarding.target}
                  />
                )}
                {result.dnsRecords.nameservers.length > 0 && (
                  <>
                    {result.dnsRecords.nameservers.map((ns) => (
                      <DnsRecordRow
                        key={ns.host}
                        label="NS"
                        type="NS"
                        host={result.domain}
                        value={ns.host}
                      />
                    ))}
                  </>
                )}
              </div>
            </div>
          )}

          {result.dnsSteps && result.dnsSteps.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-foreground">
                Provisioning Steps
              </p>
              <div className="space-y-0.5">
                {result.dnsSteps.map((step, i) => (
                  <div
                    key={`${step.step}-${i}`}
                    className="flex items-center gap-2 text-xs"
                  >
                    {step.success ? (
                      <CheckCircle2 className="h-3 w-3 text-green-600" />
                    ) : (
                      <XCircle className="h-3 w-3 text-red-500" />
                    )}
                    <span className="text-muted-foreground">
                      {step.step.replace(/_/g, ' ')}
                      {step.target && ` (${step.target})`}
                    </span>
                    {step.error && (
                      <span className="text-red-500">{step.error}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

type InboxAttemptRow = BulkInboxImportAttempt & {
  domain: string
}

function getInboxAttemptRows(
  summary: BulkInboxImportSummary | null,
): InboxAttemptRow[] {
  if (!summary) return []

  return summary.results.flatMap((domainResult) =>
    (domainResult.inboxes?.results ?? []).map((attempt) => ({
      ...attempt,
      domain: domainResult.domain,
    })),
  )
}

function InboxAttemptIcon({ status }: { status: InboxAttemptRow['status'] }) {
  if (status === 'created') {
    return <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
  }

  if (status === 'skipped') {
    return <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
  }

  return <XCircle className="h-3.5 w-3.5 text-red-500" />
}

function InboxGenerationProgressPanel({
  summary,
  progress,
  isSubmitting,
  compact = false,
  onOpen,
  onDismiss,
}: {
  summary: BulkInboxImportSummary | null
  progress: InboxImportProgress | null
  isSubmitting: boolean
  compact?: boolean
  onOpen?: () => void
  onDismiss?: () => void
}) {
  if (!progress) return null

  const completedDomains = summary?.results.length ?? 0
  const progressPercent =
    progress.totalDomains > 0
      ? Math.min(
          100,
          Math.round((completedDomains / progress.totalDomains) * 100),
        )
      : isSubmitting
        ? 0
        : 100
  const attempts = getInboxAttemptRows(summary)
  const latestAttempts = attempts.slice(-8).reverse()
  const activeDomains = progress.activeBatches.flatMap((batch) => batch.domains)
  const created = summary?.inboxes.created ?? 0
  const skipped = summary?.inboxes.skipped ?? 0
  const failed = (summary?.domains.failed ?? 0) + (summary?.inboxes.failed ?? 0)
  const completedInboxAttempts =
    created + skipped + (summary?.inboxes.failed ?? 0)

  return (
    <div
      className={`rounded-lg border border-border bg-background shadow-sm ${
        compact ? 'p-3' : 'p-3.5'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Activity
              className={`h-4 w-4 ${
                isSubmitting ? 'animate-pulse text-primary' : 'text-green-600'
              }`}
            />
            <p className="text-sm font-medium text-foreground">
              {isSubmitting
                ? 'Generating inboxes'
                : 'Inbox generation finished'}
            </p>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {completedDomains} of {progress.totalDomains} domains completed
            {progress.plannedInboxes > 0
              ? ` - ${completedInboxAttempts} of ${progress.plannedInboxes} inbox attempts returned`
              : ''}
          </p>
        </div>
        <span className="shrink-0 text-sm font-semibold text-foreground">
          {progressPercent}%
        </span>
      </div>

      <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all duration-300 ease-out"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2 text-center">
        <div className="rounded-md bg-muted/40 px-2 py-1.5">
          <p className="text-sm font-semibold text-green-600">{created}</p>
          <p className="text-[11px] text-muted-foreground">Created</p>
        </div>
        <div className="rounded-md bg-muted/40 px-2 py-1.5">
          <p className="text-sm font-semibold text-amber-600">{skipped}</p>
          <p className="text-[11px] text-muted-foreground">Skipped</p>
        </div>
        <div className="rounded-md bg-muted/40 px-2 py-1.5">
          <p className="text-sm font-semibold text-red-600">{failed}</p>
          <p className="text-[11px] text-muted-foreground">Failed</p>
        </div>
        <div className="rounded-md bg-muted/40 px-2 py-1.5">
          <p className="text-sm font-semibold text-foreground">
            {progress.activeBatches.length}
          </p>
          <p className="text-[11px] text-muted-foreground">Active</p>
        </div>
      </div>

      {activeDomains.length > 0 && (
        <div className="mt-2 rounded-md bg-primary/5 px-2 py-1.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Running:</span>{' '}
          <span className="font-mono">{activeDomains.join(', ')}</span>
        </div>
      )}

      {!compact && (
        <div className="mt-3 rounded-md border border-border bg-muted/20 p-2">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">
              Recent inbox activity
            </p>
            <p className="text-[11px] text-muted-foreground">
              {attempts.length} returned
            </p>
          </div>
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {latestAttempts.length > 0 ? (
              latestAttempts.map((attempt, index) => (
                <div
                  key={`${attempt.email ?? attempt.domain}-${attempt.status}-${index}`}
                  className="flex items-center gap-2 rounded bg-background/70 px-2 py-1.5 text-xs"
                >
                  <InboxAttemptIcon status={attempt.status} />
                  <span className="min-w-0 flex-1 truncate font-mono text-foreground">
                    {attempt.email ?? attempt.domain}
                  </span>
                  <span className="shrink-0 capitalize text-muted-foreground">
                    {attempt.status}
                  </span>
                </div>
              ))
            ) : (
              <p className="rounded bg-background/70 px-2 py-2 text-xs text-muted-foreground">
                {isSubmitting
                  ? 'Waiting for the first domain to return inbox results.'
                  : 'No inbox attempts returned for this run.'}
              </p>
            )}
          </div>
          {isSubmitting && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              You can hide this modal; generation continues in this browser tab
              and the floating progress popup can reopen it.
            </p>
          )}
        </div>
      )}

      {compact && (
        <div className="mt-3 flex items-center justify-end gap-2">
          {onOpen && (
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted/50"
            >
              <Eye className="h-3.5 w-3.5" />
              View
            </button>
          )}
          {!isSubmitting && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            >
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default function BulkImportInboxesModal({
  isOpen,
  onClose,
  onOpen,
  serverId,
  clientId,
  domainOptions,
  existingInboxes,
  initialDomainIds,
}: BulkImportInboxesModalProps) {
  const queryClient = useQueryClient()
  const activeOrganization = useActiveOrganization()
  const orgId = activeOrganization?.data?.id
  const [importMode, setImportMode] = useState<BulkImportMode>('standard')
  const [selectedServerId, setSelectedServerId] = useState(serverId ?? '')
  const [primaryDomain, setPrimaryDomain] = useState('')
  const [domainList, setDomainList] = useState('')
  const [selectedDomainIds, setSelectedDomainIds] = useState<string[]>([])
  const [hasManualDomainSelection, setHasManualDomainSelection] =
    useState(false)
  const [csvContent, setCsvContent] = useState('')
  const [inboxNames, setInboxNames] =
    useState<InboxNameField[]>(INITIAL_INBOX_NAMES)
  const [nextInboxNameId, setNextInboxNameId] = useState(2)
  const [result, setResult] = useState<BulkInboxImportSummary | null>(null)
  const [liveResult, setLiveResult] = useState<BulkInboxImportSummary | null>(
    null,
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [importProgress, setImportProgress] =
    useState<InboxImportProgress | null>(null)
  const [isProgressPanelDismissed, setIsProgressPanelDismissed] =
    useState(false)

  const { data: servers } = useServers()
  const effectiveServerId = serverId ?? selectedServerId
  const currentServer = effectiveServerId
    ? servers?.find((server) => server.id === effectiveServerId)
    : undefined
  const currentServerDomainCount = toCount(currentServer?.domainCount)
  const currentServerInboxCount = toCount(currentServer?.inboxCount)
  const verifiedDomainOptions = useMemo(() => {
    return (domainOptions ?? []).filter(
      (domain) =>
        getDomainDnsStatusSummary(domain.dnsStatus, domain.verifiedAt).state ===
        'verified',
    )
  }, [domainOptions])
  const usesVerifiedDomainPicker = verifiedDomainOptions.length > 0

  const runImportRequest = async (data: InboxImportRequest) => {
    if (!orgId) {
      throw new Error('No active organization')
    }

    return await post<BulkInboxImportSummary>(
      ENDPOINTS.INBOXES.IMPORT(orgId),
      data,
    )
  }

  const invalidateImportQueries = (targetServerId?: string) => {
    if (!orgId) return

    queryClient.invalidateQueries({
      predicate: (query) =>
        queryKeyStartsWith(query.queryKey, ['servers', orgId]),
    })
    queryClient.invalidateQueries({
      predicate: (query) =>
        queryKeyStartsWith(query.queryKey, ['domains', orgId]),
    })
    queryClient.invalidateQueries({
      predicate: (query) =>
        queryKeyStartsWith(query.queryKey, ['inboxes', orgId]),
    })
    queryClient.invalidateQueries({
      predicate: (query) =>
        queryKeyStartsWith(query.queryKey, ['mailboxes', orgId]),
    })
    queryClient.invalidateQueries({
      predicate: (query) =>
        queryKeyStartsWith(query.queryKey, ['mailboxes', 'stats', orgId]),
    })

    if (targetServerId) {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.server(orgId, targetServerId),
      })
    }
  }

  const runImportBatchWithRetry = async (
    data: InboxImportRequest,
    batchNumber: number,
    totalBatches: number,
    domains: string[],
  ) => {
    let lastError: unknown

    for (
      let attempt = 1;
      attempt <= INBOX_IMPORT_BATCH_RETRIES + 1;
      attempt += 1
    ) {
      setImportProgress((current) =>
        current
          ? {
              ...current,
              activeBatches: [
                ...current.activeBatches.filter(
                  (batch) => batch.batchNumber !== batchNumber,
                ),
                { batchNumber, domains, attempt },
              ],
            }
          : current,
      )

      try {
        return await runImportRequest(data)
      } catch (error) {
        lastError = error

        if (attempt > INBOX_IMPORT_BATCH_RETRIES) {
          break
        }

        toast.warning(
          `Batch ${batchNumber} of ${totalBatches} failed. Retrying ${domains.join(', ')} (${attempt}/${INBOX_IMPORT_BATCH_RETRIES + 1})`,
        )
        await wait(1000 * attempt)
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(
          `Batch ${batchNumber} of ${totalBatches} failed for ${domains.join(', ')}`,
        )
  }

  const parsedDomains = useMemo(() => {
    return domainList
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean)
  }, [domainList])

  const uniqueDomains = useMemo(
    () =>
      usesVerifiedDomainPicker
        ? verifiedDomainOptions
            .filter((domain) => selectedDomainIds.includes(domain.id))
            .map((domain) => domain.name.toLowerCase())
        : Array.from(new Set(parsedDomains)),
    [
      parsedDomains,
      selectedDomainIds,
      usesVerifiedDomainPicker,
      verifiedDomainOptions,
    ],
  )

  const completeInboxNames = useMemo(() => {
    const seen = new Set<string>()

    return inboxNames
      .map((name) => ({
        firstName: name.firstName.trim(),
        lastName: name.lastName.trim(),
      }))
      .filter((name) => name.firstName && name.lastName)
      .filter((name) => {
        const key = `${name.firstName.toLowerCase()}:${name.lastName.toLowerCase()}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, MAX_INBOX_NAMES)
  }, [inboxNames])

  const hasPartialInboxName = useMemo(
    () =>
      inboxNames.some((name) => {
        const hasFirstName = Boolean(name.firstName.trim())
        const hasLastName = Boolean(name.lastName.trim())
        return (hasFirstName || hasLastName) && !(hasFirstName && hasLastName)
      }),
    [inboxNames],
  )

  const previewLocalParts = useMemo(
    () => buildPreviewLocalParts(completeInboxNames),
    [completeInboxNames],
  )

  const existingInboxEmails = useMemo(
    () =>
      new Set(
        (existingInboxes ?? []).map((inbox) => inbox.email.toLowerCase()),
      ),
    [existingInboxes],
  )
  const hasExistingInboxDetails = Boolean(existingInboxes)
  const scopedVerifiedDomainIds = useMemo(() => {
    const verifiedIds = new Set(
      verifiedDomainOptions.map((domain) => domain.id),
    )
    const scopedIds = (initialDomainIds ?? []).filter((domainId) =>
      verifiedIds.has(domainId),
    )

    return scopedIds.length > 0
      ? Array.from(new Set(scopedIds))
      : verifiedDomainOptions.map((domain) => domain.id)
  }, [initialDomainIds, verifiedDomainOptions])
  const domainWorkItems = useMemo(() => {
    return verifiedDomainOptions.map((domain) => {
      const domainName = domain.name.toLowerCase()
      const expectedEmails = previewLocalParts.map(
        (localPart) => `${localPart}@${domainName}`,
      )
      const existingExpectedCount = hasExistingInboxDetails
        ? expectedEmails.filter((email) => existingInboxEmails.has(email))
            .length
        : Math.min(toCount(domain.inboxCount), expectedEmails.length)
      const missingCount = Math.max(
        0,
        expectedEmails.length - existingExpectedCount,
      )

      return {
        domain,
        expectedEmails,
        existingExpectedCount,
        missingCount,
        isComplete: expectedEmails.length > 0 && missingCount === 0,
      }
    })
  }, [
    existingInboxEmails,
    hasExistingInboxDetails,
    previewLocalParts,
    verifiedDomainOptions,
  ])
  const sortedDomainWorkItems = useMemo(
    () =>
      [...domainWorkItems].sort((a, b) => {
        if (a.isComplete === b.isComplete) return 0
        return a.isComplete ? 1 : -1
      }),
    [domainWorkItems],
  )
  const domainWorkById = useMemo(
    () => new Map(domainWorkItems.map((item) => [item.domain.id, item])),
    [domainWorkItems],
  )
  const remainingDomainIds = useMemo(() => {
    const scopedIds = new Set(scopedVerifiedDomainIds)

    return domainWorkItems
      .filter((item) => scopedIds.has(item.domain.id) && item.missingCount > 0)
      .map((item) => item.domain.id)
  }, [domainWorkItems, scopedVerifiedDomainIds])
  const remainingDomainIdsKey = useMemo(
    () => remainingDomainIds.join('|'),
    [remainingDomainIds],
  )
  const remainingDomainIdSet = useMemo(
    () => new Set(remainingDomainIds),
    [remainingDomainIds],
  )
  const selectedRemainingDomainCount = selectedDomainIds.filter((domainId) =>
    remainingDomainIdSet.has(domainId),
  ).length
  const allRemainingDomainsSelected =
    remainingDomainIds.length > 0 &&
    selectedRemainingDomainCount === remainingDomainIds.length
  const selectedDomainWorkItems = useMemo(
    () =>
      selectedDomainIds
        .map((domainId) => domainWorkById.get(domainId))
        .filter((item): item is (typeof domainWorkItems)[number] =>
          Boolean(item),
        ),
    [domainWorkById, selectedDomainIds],
  )
  const selectedMissingInboxCount = selectedDomainWorkItems.reduce(
    (total, item) => total + item.missingCount,
    0,
  )
  const selectedAttemptInboxCount =
    selectedDomainWorkItems.length * previewLocalParts.length
  const completeDomainCount = domainWorkItems.filter(
    (item) => item.isComplete,
  ).length

  useEffect(() => {
    if (
      !isOpen ||
      isSubmitting ||
      result ||
      hasManualDomainSelection ||
      !usesVerifiedDomainPicker
    ) {
      return
    }

    setSelectedDomainIds(remainingDomainIds)
    setDomainList('')
    setResult(null)
  }, [
    hasManualDomainSelection,
    isOpen,
    isSubmitting,
    remainingDomainIds,
    remainingDomainIdsKey,
    result,
    usesVerifiedDomainPicker,
  ])

  const previewInboxes = useMemo(() => {
    if (uniqueDomains.length === 0) return []
    const first = uniqueDomains[0]
    return previewLocalParts.map((localPart) => `${localPart}@${first}`)
  }, [uniqueDomains, previewLocalParts])

  const plannedInboxCount = usesVerifiedDomainPicker
    ? selectedMissingInboxCount
    : uniqueDomains.length * previewLocalParts.length
  const progressSummary = result ?? liveResult
  const completedProgressDomains = progressSummary?.results.length ?? 0
  const showFloatingProgressPanel = Boolean(
    importProgress &&
      !isOpen &&
      !isProgressPanelDismissed &&
      (isSubmitting || progressSummary),
  )

  const canSubmit = useMemo(() => {
    if (importMode === 'csv') {
      return Boolean(csvContent.trim())
    }

    return Boolean(
      uniqueDomains.length > 0 &&
        effectiveServerId &&
        !hasPartialInboxName &&
        previewLocalParts.length > 0 &&
        plannedInboxCount > 0,
    )
  }, [
    csvContent,
    importMode,
    uniqueDomains,
    effectiveServerId,
    hasPartialInboxName,
    previewLocalParts.length,
    plannedInboxCount,
  ])

  const handleClose = () => {
    if (isSubmitting) {
      onClose()
      return
    }
    setImportMode('standard')
    setDomainList('')
    setSelectedDomainIds([])
    setHasManualDomainSelection(false)
    setCsvContent('')
    setInboxNames(INITIAL_INBOX_NAMES)
    setNextInboxNameId(2)
    setResult(null)
    setLiveResult(null)
    setSelectedServerId(serverId ?? '')
    setPrimaryDomain('')
    setImportProgress(null)
    setIsProgressPanelDismissed(false)
    onClose()
  }

  const handleDismissProgressPanel = () => {
    if (isSubmitting) return
    setIsProgressPanelDismissed(true)
    setResult(null)
    setLiveResult(null)
    setImportProgress(null)
  }

  const handleSelectVerifiedDomain = (domainId: string, selected: boolean) => {
    setHasManualDomainSelection(true)
    setSelectedDomainIds((current) =>
      selected
        ? [...new Set([...current, domainId])]
        : current.filter((id) => id !== domainId),
    )
    setResult(null)
  }

  const handleSelectAllVerifiedDomains = (selected: boolean) => {
    setHasManualDomainSelection(true)
    setSelectedDomainIds(selected ? remainingDomainIds : [])
    setResult(null)
  }

  const handleCopySelectedDomains = async () => {
    if (uniqueDomains.length === 0) return
    await navigator.clipboard.writeText(uniqueDomains.join('\n'))
    toast.success(
      `Copied ${uniqueDomains.length} domain${uniqueDomains.length === 1 ? '' : 's'}`,
    )
  }

  const handleInboxNameChange = (
    id: string,
    field: 'firstName' | 'lastName',
    value: string,
  ) => {
    setInboxNames((current) =>
      current.map((name) =>
        name.id === id ? { ...name, [field]: value } : name,
      ),
    )
    setResult(null)
  }

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    if (!file) return

    if (!file.name.endsWith('.csv')) {
      toast.error('Please upload a CSV file')
      return
    }

    const content = await file.text()
    setCsvContent(content)
    setResult(null)
  }

  const handleAddInboxName = () => {
    if (inboxNames.length >= MAX_INBOX_NAMES) return

    setInboxNames((current) => [
      ...current,
      {
        id: `inbox-name-${nextInboxNameId}`,
        firstName: '',
        lastName: '',
      },
    ])
    setNextInboxNameId((current) => current + 1)
    setResult(null)
  }

  const handleRemoveInboxName = (id: string) => {
    setInboxNames((current) =>
      current.length === 1
        ? INITIAL_INBOX_NAMES
        : current.filter((name) => name.id !== id),
    )
    setResult(null)
  }

  const handleImport = async () => {
    if (importMode === 'csv') {
      try {
        setIsSubmitting(true)
        setResult(null)
        setLiveResult(null)
        setIsProgressPanelDismissed(false)
        setImportProgress({
          totalBatches: 1,
          totalDomains: Math.max(
            1,
            csvContent.trim().split(/\r?\n/).filter(Boolean).length - 1,
          ),
          plannedInboxes: 0,
          completedBatches: 0,
          activeBatches: [
            {
              batchNumber: 1,
              domains: ['CSV upload'],
              attempt: 1,
            },
          ],
        })
        const response = await runImportRequest({
          csvContent,
          ...(effectiveServerId ? { serverId: effectiveServerId } : {}),
          clientId: clientId || undefined,
          ...(primaryDomain.trim()
            ? { primaryDomain: primaryDomain.trim() }
            : {}),
        })

        setResult(response)
        setLiveResult(response)
        setImportProgress((current) =>
          current
            ? {
                ...current,
                totalDomains: Math.max(
                  current.totalDomains,
                  response.results.length,
                ),
                completedBatches: 1,
                activeBatches: [],
              }
            : current,
        )
        invalidateImportQueries(effectiveServerId)

        const totalDomains =
          response.domains.created +
          response.domains.skipped +
          response.domains.failed
        const totalFailed = response.domains.failed + response.inboxes.failed

        if (totalFailed > 0) {
          if (response.inboxes.created > 0) {
            toast.warning(
              `Imported ${response.inboxes.created} inbox${response.inboxes.created === 1 ? '' : 'es'} across ${totalDomains} domain${totalDomains === 1 ? '' : 's'} with ${totalFailed} failure${totalFailed === 1 ? '' : 's'}`,
            )
          } else {
            toast.error(
              `CSV import failed with ${totalFailed} failure${totalFailed === 1 ? '' : 's'}`,
            )
          }
          return
        }

        toast.success(
          `Imported ${response.inboxes.created} inbox${response.inboxes.created === 1 ? '' : 'es'} across ${totalDomains} domain${totalDomains === 1 ? '' : 's'}`,
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Import failed'
        toast.error(
          message === 'Failed to fetch'
            ? 'The CSV import request did not return a response. Retry with a smaller file or start with one inbox as a smoke test.'
            : message,
        )
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    if (!effectiveServerId) {
      toast.error('Please select a server')
      return
    }

    const domainBatches: string[][] = []
    for (
      let index = 0;
      index < uniqueDomains.length;
      index += INBOX_IMPORT_BATCH_SIZE
    ) {
      domainBatches.push(
        uniqueDomains.slice(index, index + INBOX_IMPORT_BATCH_SIZE),
      )
    }

    const aggregate = createEmptyImportSummary()
    const domainOrder = new Map(
      uniqueDomains.map((domain, index) => [domain, index]),
    )

    setIsSubmitting(true)
    setResult(null)
    setLiveResult(createEmptyImportSummary())
    setIsProgressPanelDismissed(false)
    setImportProgress({
      totalBatches: domainBatches.length,
      totalDomains: uniqueDomains.length,
      plannedInboxes: usesVerifiedDomainPicker
        ? selectedAttemptInboxCount
        : plannedInboxCount,
      completedBatches: 0,
      activeBatches: [],
    })

    try {
      await runWithConcurrency(
        domainBatches,
        INBOX_IMPORT_BATCH_CONCURRENCY,
        async (domains, index) => {
          const batchNumber = index + 1
          let response: BulkInboxImportSummary

          try {
            response = await runImportBatchWithRetry(
              {
                domains: domains.join('\n'),
                serverId: effectiveServerId,
                clientId: clientId || undefined,
                ...(primaryDomain.trim()
                  ? { primaryDomain: primaryDomain.trim() }
                  : {}),
                inboxNames: completeInboxNames,
              },
              batchNumber,
              domainBatches.length,
              domains,
            )
          } catch (error) {
            const message =
              error instanceof Error ? error.message : 'Import failed'
            response = failedBatchSummary(
              domains,
              message === 'Failed to fetch'
                ? 'The inbox generation request did not return a response. Retry safely; existing inboxes are skipped.'
                : message,
            )
            toast.error(
              `Batch ${batchNumber} failed for ${domains.join(', ')}: ${response.results[0]?.detail ?? message}`,
            )
          }

          mergeImportSummary(aggregate, response)
          aggregate.results.sort(
            (a, b) =>
              (domainOrder.get(a.domain) ?? Number.MAX_SAFE_INTEGER) -
              (domainOrder.get(b.domain) ?? Number.MAX_SAFE_INTEGER),
          )
          setLiveResult(cloneImportSummary(aggregate))
          setImportProgress((current) =>
            current
              ? {
                  ...current,
                  completedBatches: Math.min(
                    current.totalBatches,
                    current.completedBatches + 1,
                  ),
                  activeBatches: current.activeBatches.filter(
                    (batch) => batch.batchNumber !== batchNumber,
                  ),
                }
              : current,
          )
        },
      )

      setResult(aggregate)
      setLiveResult(cloneImportSummary(aggregate))
      invalidateImportQueries(effectiveServerId)
      const totalInboxes = aggregate.inboxes.created
      const totalDomains = aggregate.domains.created + aggregate.domains.skipped
      const totalFailed = aggregate.domains.failed + aggregate.inboxes.failed
      const stagedDomains = aggregate.results.filter(
        (domain) =>
          domain.status !== 'failed' && domain.publicDnsVerified === false,
      ).length

      if (totalFailed > 0) {
        const message =
          totalInboxes > 0
            ? `Provisioned ${totalInboxes} inbox${totalInboxes === 1 ? '' : 'es'} with ${totalFailed} failure${totalFailed === 1 ? '' : 's'}`
            : `Import failed with ${totalFailed} failure${totalFailed === 1 ? '' : 's'}`

        if (totalInboxes > 0) {
          toast.warning(message)
        } else {
          toast.error(message)
        }
        return
      }

      if (stagedDomains > 0 && totalInboxes === 0) {
        toast.success(
          `Staged ${stagedDomains} domain${stagedDomains === 1 ? '' : 's'}. Update registrar nameservers, then rerun import to create inboxes.`,
        )
        return
      }

      if (stagedDomains > 0) {
        toast.warning(
          `Provisioned ${totalInboxes} inbox${totalInboxes === 1 ? '' : 'es'} across ${totalDomains} domain${totalDomains === 1 ? '' : 's'}; ${stagedDomains} domain${stagedDomains === 1 ? '' : 's'} still waiting for nameserver delegation.`,
        )
        return
      }

      toast.success(
        `Provisioned ${totalInboxes} inbox${totalInboxes === 1 ? '' : 'es'} across ${totalDomains} domain${totalDomains === 1 ? '' : 's'}`,
      )
    } catch (error) {
      if (aggregate.results.length > 0) {
        setResult(aggregate)
        setLiveResult(cloneImportSummary(aggregate))
        invalidateImportQueries(effectiveServerId)
      }

      const message = error instanceof Error ? error.message : 'Import failed'
      toast.error(
        message === 'Failed to fetch'
          ? 'The inbox import request did not return a response. Retrying the import will resume safely because existing domains and inboxes are skipped.'
          : message,
      )
    } finally {
      setIsSubmitting(false)
      setImportProgress((current) =>
        current
          ? {
              ...current,
              activeBatches: [],
            }
          : current,
      )
    }
  }

  return (
    <>
      {showFloatingProgressPanel && (
        <div className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))]">
          <InboxGenerationProgressPanel
            summary={progressSummary}
            progress={importProgress}
            isSubmitting={isSubmitting}
            compact
            onOpen={onOpen}
            onDismiss={handleDismissProgressPanel}
          />
        </div>
      )}

      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        title="Generate Inboxes"
        subtitle="Create standard mailbox patterns for verified domains or import a Smartlead-style mailbox CSV."
        className="max-w-2xl"
      >
        <div className="flex max-h-[calc(100vh-12rem)] flex-col gap-4">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {!result ? (
              <>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground">
                    Import mode
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        setImportMode('standard')
                        setResult(null)
                      }}
                      className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                        importMode === 'standard'
                          ? 'border-primary bg-primary/5 text-foreground'
                          : 'border-border text-muted-foreground hover:bg-muted/40'
                      }`}
                    >
                      <span className="block font-medium">
                        Verified domains
                      </span>
                      <span className="block text-xs">
                        Select approved domains and generate the usual mailbox
                        patterns.
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImportMode('csv')
                        setResult(null)
                      }}
                      className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                        importMode === 'csv'
                          ? 'border-primary bg-primary/5 text-foreground'
                          : 'border-border text-muted-foreground hover:bg-muted/40'
                      }`}
                    >
                      <span className="block font-medium">CSV upload</span>
                      <span className="block text-xs">
                        Accept Smartlead-style rows like `from_name`,
                        `from_email`, `user_name`, `password`, and IMAP fields.
                      </span>
                    </button>
                  </div>
                </div>

                {!serverId && (
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-foreground">
                      {importMode === 'csv' ? 'Fallback server' : 'Server'}
                    </label>
                    <Select
                      value={selectedServerId || undefined}
                      onValueChange={setSelectedServerId}
                      disabled={!servers || servers.length === 0}
                    >
                      <SelectTrigger className="rounded-lg">
                        <SelectValue placeholder="Select a server..." />
                      </SelectTrigger>
                      <SelectContent>
                        {servers?.map((server) => (
                          <SelectItem key={server.id} value={server.id}>
                            {server.name} ({server.hostname})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {servers && servers.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        Add a server before importing inboxes.
                      </p>
                    )}
                    {importMode === 'csv' && servers && servers.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        Optional. Used when a CSV row references a domain the
                        app does not know yet, or when the row does not already
                        map to a server.
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-foreground">
                    Primary domain for forwarding
                  </label>
                  <input
                    value={primaryDomain}
                    onChange={(event) => {
                      setPrimaryDomain(event.target.value)
                      setResult(null)
                    }}
                    placeholder="mortonstreet.ai"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  />
                  <p className="text-xs text-muted-foreground">
                    {importMode === 'csv'
                      ? 'Only used when this import needs to create a missing domain before the inbox row can be saved.'
                      : 'Every domain in this batch redirects visitors to this primary domain. Leave blank to use the client profile.'}
                  </p>
                </div>

                {importMode === 'csv' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <label className="text-sm font-medium text-foreground">
                        Inbox CSV
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted/50">
                        <Upload className="h-4 w-4" />
                        Upload file
                        <input
                          type="file"
                          accept=".csv"
                          className="hidden"
                          onChange={handleFileChange}
                        />
                      </label>
                    </div>
                    <textarea
                      value={csvContent}
                      onChange={(event) => {
                        setCsvContent(event.target.value)
                        setResult(null)
                      }}
                      rows={10}
                      placeholder="from_name,from_email,user_name,password,smtp_host,smtp_port,imap_host,imap_port,max_email_per_day,warmup_enabled,total_warmup_per_day,daily_rampup,reply_rate_percentage,imap_user_name,imap_password"
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm"
                    />
                    <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                      <p>
                        Smartlead-style headers are supported directly,
                        including{' '}
                        <code className="rounded bg-muted px-1 py-0.5">
                          from_name
                        </code>
                        ,{' '}
                        <code className="rounded bg-muted px-1 py-0.5">
                          from_email
                        </code>
                        ,{' '}
                        <code className="rounded bg-muted px-1 py-0.5">
                          user_name
                        </code>
                        ,{' '}
                        <code className="rounded bg-muted px-1 py-0.5">
                          password
                        </code>
                        ,{' '}
                        <code className="rounded bg-muted px-1 py-0.5">
                          smtp_host
                        </code>
                        ,{' '}
                        <code className="rounded bg-muted px-1 py-0.5">
                          imap_host
                        </code>
                        ,{' '}
                        <code className="rounded bg-muted px-1 py-0.5">
                          imap_user_name
                        </code>
                        , and{' '}
                        <code className="rounded bg-muted px-1 py-0.5">
                          imap_password
                        </code>
                        .
                      </p>
                      <p className="mt-1">
                        If a domain from the CSV does not exist yet, the
                        fallback server above is used to create it before
                        importing the mailbox row.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      {usesVerifiedDomainPicker ? (
                        <>
                          <div className="flex items-center justify-between gap-3">
                            <label className="text-sm font-medium text-foreground">
                              Verified domains
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleCopySelectedDomains}
                                disabled={uniqueDomains.length === 0}
                                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <Copy className="h-3.5 w-3.5" />
                                Copy selected
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSelectAllVerifiedDomains(
                                    !allRemainingDomainsSelected,
                                  )
                                }
                                disabled={remainingDomainIds.length === 0}
                                className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted/50"
                              >
                                {allRemainingDomainsSelected
                                  ? 'Clear all'
                                  : 'Select remaining'}
                              </button>
                            </div>
                          </div>
                          <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
                            {sortedDomainWorkItems.map((item) => {
                              const selected = selectedDomainIds.includes(
                                item.domain.id,
                              )
                              const disabled = item.isComplete

                              return (
                                <label
                                  key={item.domain.id}
                                  className={`flex items-center gap-3 border-b border-border px-3 py-2 text-sm last:border-b-0 ${
                                    disabled
                                      ? 'cursor-not-allowed bg-muted/20 text-muted-foreground'
                                      : 'cursor-pointer hover:bg-muted/30'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={selected}
                                    disabled={disabled}
                                    onChange={(event) =>
                                      handleSelectVerifiedDomain(
                                        item.domain.id,
                                        event.target.checked,
                                      )
                                    }
                                    className="rounded border-border"
                                  />
                                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                    {item.domain.name}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                                      item.isComplete
                                        ? 'bg-green-100 text-green-700'
                                        : 'bg-amber-100 text-amber-700'
                                    }`}
                                  >
                                    {item.isComplete
                                      ? 'Complete'
                                      : `${item.missingCount} remaining`}
                                  </span>
                                </label>
                              )
                            })}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {selectedRemainingDomainCount} of{' '}
                            {remainingDomainIds.length} domain
                            {remainingDomainIds.length !== 1 ? 's' : ''} needing
                            inboxes selected.{' '}
                            {completeDomainCount > 0 && (
                              <>{completeDomainCount} already complete. </>
                            )}
                            {plannedInboxCount > 0 ? (
                              <span className="font-medium text-foreground">
                                {plannedInboxCount} new inbox
                                {plannedInboxCount !== 1 ? 'es' : ''} will be
                                generated.
                              </span>
                            ) : (
                              <span className="font-medium text-foreground">
                                No remaining inboxes for the current name
                                pattern.
                              </span>
                            )}
                          </p>
                        </>
                      ) : (
                        <>
                          <label className="text-sm font-medium text-foreground">
                            Domains
                          </label>
                          <textarea
                            value={domainList}
                            onChange={(event) => {
                              setDomainList(event.target.value)
                              setResult(null)
                            }}
                            rows={8}
                            placeholder={
                              'mortonstreetpartners.xyz\nmortonstreetai.com\nmortonstreetpartners.net'
                            }
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm"
                          />
                          <p className="text-xs text-muted-foreground">
                            One domain per line.{' '}
                            {uniqueDomains.length > 0 && (
                              <span className="font-medium text-foreground">
                                {uniqueDomains.length} domain
                                {uniqueDomains.length !== 1
                                  ? 's'
                                  : ''} &middot; {plannedInboxCount} inbox
                                {plannedInboxCount !== 1 ? 'es' : ''} will be
                                created
                              </span>
                            )}
                          </p>
                        </>
                      )}
                      {uniqueDomains.length >
                        INBOX_IMPORT_BATCH_CONCURRENCY && (
                        <p className="text-xs text-muted-foreground">
                          Large runs are processed with up to{' '}
                          {INBOX_IMPORT_BATCH_CONCURRENCY} domains running at
                          once so progress updates continue without overloading
                          the mail server.
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3">
                        <label className="text-sm font-medium text-foreground">
                          Inbox names
                        </label>
                        <button
                          type="button"
                          onClick={handleAddInboxName}
                          disabled={inboxNames.length >= MAX_INBOX_NAMES}
                          className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add name
                        </button>
                      </div>
                      <div className="space-y-2">
                        <div className="grid gap-3 px-0.5 text-xs text-muted-foreground sm:grid-cols-[1fr_1fr_36px]">
                          <span>First</span>
                          <span>Last</span>
                          <span className="sr-only">Remove</span>
                        </div>
                        {inboxNames.map((name) => (
                          <div
                            key={name.id}
                            className="grid items-center gap-3 sm:grid-cols-[1fr_1fr_36px]"
                          >
                            <input
                              value={name.firstName}
                              onChange={(event) =>
                                handleInboxNameChange(
                                  name.id,
                                  'firstName',
                                  event.target.value,
                                )
                              }
                              aria-label="Inbox first name"
                              placeholder="firstname"
                              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                            />
                            <input
                              value={name.lastName}
                              onChange={(event) =>
                                handleInboxNameChange(
                                  name.id,
                                  'lastName',
                                  event.target.value,
                                )
                              }
                              aria-label="Inbox last name"
                              placeholder="lastname"
                              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveInboxName(name.id)}
                              disabled={inboxNames.length === 1}
                              aria-label="Remove inbox name"
                              className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Add up to four names. The four standard inbox patterns
                        are split across the names you add.
                      </p>
                      {hasPartialInboxName && (
                        <p className="text-xs text-red-600">
                          Complete both fields for each name before
                          provisioning.
                        </p>
                      )}
                    </div>

                    {previewInboxes.length > 0 && (
                      <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                        <p className="mb-1.5 text-xs font-medium text-foreground">
                          Preview ({uniqueDomains[0]})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {previewInboxes.map((email) => (
                            <span
                              key={email}
                              className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground"
                            >
                              {email}
                            </span>
                          ))}
                        </div>
                        {uniqueDomains.length > 1 && (
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            Same pattern repeated for {uniqueDomains.length - 1}{' '}
                            more domain
                            {uniqueDomains.length - 1 !== 1 ? 's' : ''}
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-xs uppercase text-muted-foreground">
                      Domains In This Run
                    </p>
                    <p className="text-2xl font-semibold text-foreground">
                      {result.domains.created +
                        result.domains.skipped +
                        result.domains.failed}
                    </p>
                    {(result.domains.created > 0 ||
                      result.domains.skipped > 0) && (
                      <p className="text-xs text-muted-foreground">
                        {result.domains.created} new, {result.domains.skipped}{' '}
                        already existed
                      </p>
                    )}
                  </div>
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-xs uppercase text-muted-foreground">
                      New Inboxes This Run
                    </p>
                    <p className="text-2xl font-semibold text-foreground">
                      {result.inboxes.created}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Newly provisioned only
                    </p>
                  </div>
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-xs uppercase text-muted-foreground">
                      Existing Inboxes Skipped
                    </p>
                    <p className="text-2xl font-semibold text-foreground">
                      {result.inboxes.skipped}
                    </p>
                    {result.inboxes.skipped > 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Already provisioned earlier
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No existing inboxes were reused
                      </p>
                    )}
                  </div>
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-xs uppercase text-muted-foreground">
                      Failed This Run
                    </p>
                    <p
                      className={`text-2xl font-semibold ${
                        result.domains.failed + result.inboxes.failed > 0
                          ? 'text-red-600'
                          : 'text-foreground'
                      }`}
                    >
                      {result.domains.failed + result.inboxes.failed}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Domain and inbox failures combined
                    </p>
                  </div>
                </div>

                {currentServer && (
                  <div className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
                    Current server total on{' '}
                    <span className="font-medium text-foreground">
                      {currentServer.name}
                    </span>
                    :{' '}
                    <span className="font-medium text-foreground">
                      {currentServerDomainCount} domains
                    </span>{' '}
                    and{' '}
                    <span className="font-medium text-foreground">
                      {currentServerInboxCount} inboxes
                    </span>
                    .
                  </div>
                )}

                <div className="max-h-80 space-y-2 overflow-y-auto">
                  {result.results.map((domainResult) => (
                    <DomainResultCard
                      key={domainResult.domain}
                      result={domainResult}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {importProgress && (isSubmitting || progressSummary) && (
            <div className="shrink-0">
              <InboxGenerationProgressPanel
                summary={progressSummary}
                progress={importProgress}
                isSubmitting={isSubmitting}
              />
            </div>
          )}

          <div className="flex shrink-0 items-center justify-end gap-3 border-t border-border pt-3">
            {result ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setResult(null)
                    setLiveResult(null)
                    setImportProgress(null)
                    setIsProgressPanelDismissed(false)
                    setHasManualDomainSelection(false)
                    setDomainList('')
                    setCsvContent('')
                  }}
                  className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
                >
                  {importMode === 'csv' ? 'Import more' : 'Generate more'}
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Done
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
                >
                  {isSubmitting ? 'Hide modal' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={!canSubmit || isSubmitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {importMode === 'csv' ? (
                    <Upload className="h-4 w-4" />
                  ) : (
                    <Mail className="h-4 w-4" />
                  )}
                  {isSubmitting
                    ? importMode === 'standard' && importProgress
                      ? `Generating ${completedProgressDomains}/${importProgress.totalDomains} domains...`
                      : 'Importing...'
                    : importMode === 'csv'
                      ? 'Import inbox CSV'
                      : `Generate ${plannedInboxCount || ''} inboxes`}
                </button>
              </>
            )}
          </div>
        </div>
      </Modal>
    </>
  )
}
