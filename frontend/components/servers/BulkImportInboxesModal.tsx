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

function DomainResultCard({ result }: { result: BulkInboxImportDomainResult }) {
  const [expanded, setExpanded] = useState(false)

  const statusIcon =
    result.status === 'created' ? (
      <CheckCircle2 className="h-4 w-4 text-green-600" />
    ) : result.status === 'skipped' ? (
      <AlertTriangle className="h-4 w-4 text-amber-500" />
    ) : (
      <XCircle className="h-4 w-4 text-red-500" />
    )

  const dnsOk = result.dnsSteps?.every((step) => step.success) ?? false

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
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              dnsOk
                ? 'bg-green-100 text-green-700'
                : 'bg-amber-100 text-amber-700'
            }`}
          >
            {dnsOk ? 'DNS ready' : 'DNS warnings'}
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

          {result.inboxes && result.inboxes.emails.length > 0 && (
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
          )}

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
  const [domainList, setDomainList] = useState('')
  const [firstName, setFirstName] = useState('firstname')
  const [lastName, setLastName] = useState('lastname')
  const [result, setResult] = useState<BulkInboxImportSummary | null>(null)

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

  const previewInboxes = useMemo(() => {
    if (uniqueDomains.length === 0 || !firstName.trim() || !lastName.trim())
      return []
    const f = firstName.trim().toLowerCase()
    const l = lastName.trim().toLowerCase()
    const first = uniqueDomains[0]
    return [
      `${f}@${first}`,
      `${f.charAt(0)}${l}@${first}`,
      `${f}.${l}@${first}`,
      `${f}${l}@${first}`,
    ]
  }, [uniqueDomains, firstName, lastName])

  const canSubmit = useMemo(() => {
    return Boolean(
      uniqueDomains.length > 0 &&
        effectiveServerId &&
        firstName.trim() &&
        lastName.trim(),
    )
  }, [uniqueDomains, effectiveServerId, firstName, lastName])

  const handleClose = () => {
    setDomainList('')
    setFirstName('firstname')
    setLastName('lastname')
    setResult(null)
    setSelectedServerId(serverId ?? '')
    onClose()
  }

  const handleImport = async () => {
    try {
      const response = await importInboxes.mutateAsync({
        domains: domainList,
        serverId: effectiveServerId,
        clientId: clientId || undefined,
        firstName,
        lastName,
      })

      setResult(response)
      const totalInboxes = response.inboxes.created
      const totalDomains = response.domains.created + response.domains.skipped
      const totalFailed = response.domains.failed + response.inboxes.failed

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

      toast.success(
        `Provisioned ${totalInboxes} inbox${totalInboxes === 1 ? '' : 'es'} across ${totalDomains} domain${totalDomains === 1 ? '' : 's'}`,
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Import failed')
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Bulk Import Inboxes"
      subtitle="Paste domains to auto-provision DNS and create 4 inboxes per domain."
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
                Domains
              </label>
              <textarea
                value={domainList}
                onChange={(event) => {
                  setDomainList(event.target.value)
                  setResult(null)
                }}
                rows={8}
                placeholder={'example.com\nmydomain.io\nanotherdomain.com'}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm"
              />
              <p className="text-xs text-muted-foreground">
                One domain per line.{' '}
                {uniqueDomains.length > 0 && (
                  <span className="font-medium text-foreground">
                    {uniqueDomains.length} domain
                    {uniqueDomains.length !== 1 ? 's' : ''} &middot;{' '}
                    {uniqueDomains.length * 4} inboxes will be created
                  </span>
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">
                Inbox name
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  placeholder="firstname"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
                <input
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  placeholder="lastname"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                First and last name used to generate 4 inbox variants per
                domain.
              </p>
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
                className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImport}
                disabled={!canSubmit || importInboxes.isPending}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {importInboxes.isPending
                  ? 'Provisioning...'
                  : `Provision ${uniqueDomains.length * 4 || ''} inboxes`}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
