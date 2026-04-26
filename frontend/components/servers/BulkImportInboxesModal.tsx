'use client'

import { useMemo, useState } from 'react'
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
  useBulkImportInboxes,
  useServers,
  type BulkInboxImportSummary,
  type BulkInboxImportDomainResult,
} from '@/hooks/api/useServers'
import { toast } from 'sonner'

interface BulkImportInboxesModalProps {
  isOpen: boolean
  onClose: () => void
  serverId?: string
  clientId?: string
}

type InboxNameField = {
  id: string
  firstName: string
  lastName: string
}

const MAX_INBOX_NAMES = 4
const INBOX_IMPORT_BATCH_SIZE = 4
const INITIAL_INBOX_NAMES: InboxNameField[] = [
  { id: 'inbox-name-1', firstName: 'firstname', lastName: 'lastname' },
]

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
              {result.inboxes.created} inbox
              {result.inboxes.created !== 1 ? 'es' : ''} created
              {result.inboxes.skipped > 0 &&
                `, ${result.inboxes.skipped} skipped`}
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

export default function BulkImportInboxesModal({
  isOpen,
  onClose,
  serverId,
  clientId,
}: BulkImportInboxesModalProps) {
  const [selectedServerId, setSelectedServerId] = useState(serverId ?? '')
  const [primaryDomain, setPrimaryDomain] = useState('')
  const [domainList, setDomainList] = useState('')
  const [inboxNames, setInboxNames] =
    useState<InboxNameField[]>(INITIAL_INBOX_NAMES)
  const [nextInboxNameId, setNextInboxNameId] = useState(2)
  const [result, setResult] = useState<BulkInboxImportSummary | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [batchProgress, setBatchProgress] = useState<{
    current: number
    total: number
  } | null>(null)

  const { data: servers } = useServers()
  const importInboxes = useBulkImportInboxes()
  const effectiveServerId = serverId ?? selectedServerId

  const parsedDomains = useMemo(() => {
    return domainList
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean)
  }, [domainList])

  const uniqueDomains = useMemo(
    () => Array.from(new Set(parsedDomains)),
    [parsedDomains],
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

  const previewInboxes = useMemo(() => {
    if (uniqueDomains.length === 0) return []
    const first = uniqueDomains[0]
    return previewLocalParts.map((localPart) => `${localPart}@${first}`)
  }, [uniqueDomains, previewLocalParts])

  const plannedInboxCount = uniqueDomains.length * previewLocalParts.length

  const canSubmit = useMemo(() => {
    return Boolean(
      uniqueDomains.length > 0 &&
        effectiveServerId &&
        !hasPartialInboxName &&
        previewLocalParts.length > 0,
    )
  }, [
    uniqueDomains,
    effectiveServerId,
    hasPartialInboxName,
    previewLocalParts.length,
  ])

  const handleClose = () => {
    if (isSubmitting) return
    setDomainList('')
    setInboxNames(INITIAL_INBOX_NAMES)
    setNextInboxNameId(2)
    setResult(null)
    setSelectedServerId(serverId ?? '')
    setPrimaryDomain('')
    setBatchProgress(null)
    onClose()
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

    const aggregate: BulkInboxImportSummary = {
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

    setIsSubmitting(true)
    setBatchProgress({
      current: 0,
      total: domainBatches.length,
    })
    let currentBatchNumber = 0

    try {
      for (const [index, domains] of domainBatches.entries()) {
        currentBatchNumber = index + 1
        setBatchProgress({
          current: currentBatchNumber,
          total: domainBatches.length,
        })

        const response = await importInboxes.mutateAsync({
          domains: domains.join('\n'),
          serverId: effectiveServerId,
          clientId: clientId || undefined,
          ...(primaryDomain.trim()
            ? { primaryDomain: primaryDomain.trim() }
            : {}),
          inboxNames: completeInboxNames,
        })

        aggregate.success = aggregate.success && response.success
        aggregate.domains.created += response.domains.created
        aggregate.domains.skipped += response.domains.skipped
        aggregate.domains.failed += response.domains.failed
        aggregate.inboxes.created += response.inboxes.created
        aggregate.inboxes.skipped += response.inboxes.skipped
        aggregate.inboxes.failed += response.inboxes.failed
        aggregate.results.push(...response.results)
      }

      setResult(aggregate)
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
      const message = error instanceof Error ? error.message : 'Import failed'
      toast.error(
        message === 'Failed to fetch'
          ? currentBatchNumber > 0
            ? `The inbox import timed out during batch ${currentBatchNumber} of ${domainBatches.length}. Retry the batch or reduce the domain count further.`
            : 'The inbox import request did not return a response. Start with one domain as a smoke test, then rerun the full batch.'
          : message,
      )
    } finally {
      setIsSubmitting(false)
      setBatchProgress(null)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Bulk Import Inboxes"
      subtitle="Paste domains to create the standard inbox set. Start with one domain if you want a quick smoke test."
      className="max-w-2xl"
    >
      <div className="max-h-[calc(100vh-12rem)] space-y-4 overflow-y-auto pr-1">
        {!result ? (
          <>
            {!serverId && (
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-foreground">
                  Server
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
                Every domain in this batch redirects visitors to this primary
                domain. Leave blank to use the client profile.
              </p>
            </div>

            <div className="space-y-1.5">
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
                    {uniqueDomains.length !== 1 ? 's' : ''} &middot;{' '}
                    {plannedInboxCount} inbox
                    {plannedInboxCount !== 1 ? 'es' : ''} will be created
                  </span>
                )}
              </p>
              {uniqueDomains.length > INBOX_IMPORT_BATCH_SIZE && (
                <p className="text-xs text-muted-foreground">
                  Large runs are sent in batches of{' '}
                  {INBOX_IMPORT_BATCH_SIZE} domains to avoid API timeouts.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Start with one delegated domain first if you want to confirm the
                full inbox flow before running the full batch.
              </p>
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
                Add up to four names. The four standard inbox patterns are split
                across the names you add.
              </p>
              {hasPartialInboxName && (
                <p className="text-xs text-red-600">
                  Complete both fields for each name before provisioning.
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
                    Same pattern repeated for {uniqueDomains.length - 1} more
                    domain{uniqueDomains.length - 1 !== 1 ? 's' : ''}
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Domains
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.domains.created + result.domains.skipped}
                </p>
                {result.domains.skipped > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {result.domains.skipped} existing
                  </p>
                )}
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Inboxes Created
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.inboxes.created}
                </p>
                {result.inboxes.skipped > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {result.inboxes.skipped} skipped
                  </p>
                )}
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Failed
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
              </div>
            </div>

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

        <div className="flex items-center justify-end gap-3 border-t border-border pt-3">
          {result ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setResult(null)
                  setDomainList('')
                }}
                className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                Import more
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
                disabled={isSubmitting}
                className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImport}
                disabled={!canSubmit || isSubmitting}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {isSubmitting
                  ? batchProgress
                    ? `Provisioning ${batchProgress.current}/${batchProgress.total}...`
                    : 'Provisioning...'
                  : `Provision ${plannedInboxCount || ''} inboxes`}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
