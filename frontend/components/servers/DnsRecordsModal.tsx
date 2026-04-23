'use client'

import { useState } from 'react'
import {
  AlertCircle,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Copy,
  Globe,
  Mail,
  Server,
  Shield,
  ShieldCheck,
  FileText,
} from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import type { Domain } from '@/hooks/api/useServers'
import { toast } from 'sonner'

type DnsRecordPayload = {
  a?: { host?: string; value?: string }
  aaaa?: { host?: string; values?: string[] }
  nameservers?: Array<{ host?: string; ip?: string; ipv6?: string }>
  mx?: Array<{ priority?: number; host?: string }>
  spf?: string
  dkim?: {
    selector?: string
    publicKey?: string
    host?: string
  }
  dmarc?: string
  urlForwarding?: {
    status?: 'configured' | 'pending'
    target?: string
    hosts?: string[]
    source?: 'request' | 'client'
    dnsTarget?: {
      type?: 'A' | 'CNAME'
      values?: string[]
    }
    error?: string
  } | null
}

type DnsStatusPayload = Record<
  string,
  | {
      verified?: boolean
      configured?: boolean
      record?: string
      error?: string
      checkedAt?: string
    }
  | unknown
>

interface DnsRecordsModalProps {
  isOpen: boolean
  onClose: () => void
  domain?: Domain | null
  contextLabel?: string
  isLoading?: boolean
}

function parsePayload<T>(value: unknown, fallback: T): T {
  if (!value) return fallback
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return fallback
    }
  }
  return value as T
}

function fqdn(host: string | undefined, domainName: string) {
  if (!host) return domainName
  if (host.endsWith(domainName) || host.endsWith('.')) return host
  return `${host}.${domainName}`
}

function verificationFor(status: DnsStatusPayload, key: string) {
  const value = status[key]
  if (!value || typeof value !== 'object') return null
  return value as {
    verified?: boolean
    configured?: boolean
    record?: string
    error?: string
    checkedAt?: string
  }
}

const RECORD_META: Record<
  string,
  { icon: React.ElementType; label: string; color: string; bg: string }
> = {
  NS: {
    icon: Globe,
    label: 'Nameserver',
    color: 'text-violet-600',
    bg: 'bg-violet-50 border-violet-100',
  },
  A: {
    icon: Server,
    label: 'Address',
    color: 'text-blue-600',
    bg: 'bg-blue-50 border-blue-100',
  },
  MX: {
    icon: Mail,
    label: 'Mail Exchange',
    color: 'text-rose-600',
    bg: 'bg-rose-50 border-rose-100',
  },
  SPF: {
    icon: Shield,
    label: 'SPF',
    color: 'text-emerald-600',
    bg: 'bg-emerald-50 border-emerald-100',
  },
  DKIM: {
    icon: ShieldCheck,
    label: 'DKIM',
    color: 'text-amber-600',
    bg: 'bg-amber-50 border-amber-100',
  },
  DMARC: {
    icon: FileText,
    label: 'DMARC',
    color: 'text-cyan-600',
    bg: 'bg-cyan-50 border-cyan-100',
  },
  FORWARD: {
    icon: Globe,
    label: 'Forward',
    color: 'text-indigo-600',
    bg: 'bg-indigo-50 border-indigo-100',
  },
}

function RecordTypeBadge({ recordType }: { recordType: string }) {
  const meta = RECORD_META[recordType] || {
    icon: Globe,
    label: recordType,
    color: 'text-neutral-600',
    bg: 'bg-neutral-50 border-neutral-100',
  }
  const Icon = meta.icon
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold ${meta.color} ${meta.bg}`}
    >
      <Icon className="h-3 w-3" />
      {recordType}
    </span>
  )
}

function TruncatedValue({
  value,
  maxLength = 64,
}: {
  value: string
  maxLength?: number
}) {
  const [expanded, setExpanded] = useState(false)
  const isLong = value.length > maxLength

  const copyRecord = async () => {
    await navigator.clipboard.writeText(value)
    toast.success('Value copied to clipboard')
  }

  return (
    <div className="group/val relative min-w-0">
      <div className="flex items-start gap-2">
        <div
          className={`min-w-0 flex-1 rounded-md bg-muted/60 px-3 py-2 font-mono text-xs leading-relaxed text-foreground/80 ${
            !expanded && isLong ? 'line-clamp-2' : ''
          }`}
          style={{ wordBreak: 'break-all' }}
        >
          {value}
        </div>
        <button
          type="button"
          onClick={copyRecord}
          className="mt-1.5 shrink-0 rounded-md p-1.5 text-muted-foreground opacity-0 transition-all hover:bg-muted hover:text-foreground group-hover/val:opacity-100"
          title="Copy value"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="mt-1 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3 w-3" /> Collapse
            </>
          ) : (
            <>
              <ChevronDown className="h-3 w-3" /> Show full value
            </>
          )}
        </button>
      )}
    </div>
  )
}

function VerificationBadge({
  verification,
}: {
  verification: {
    verified?: boolean
    configured?: boolean
    error?: string
    checkedAt?: string
  } | null
}) {
  if (!verification) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
        Generated
      </span>
    )
  }

  if (verification.verified || verification.configured) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
        <CheckCircle className="h-3 w-3" />
        {verification.configured && !verification.verified
          ? 'Configured'
          : 'Verified'}
      </span>
    )
  }

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
      title={verification.error}
    >
      <AlertCircle className="h-3 w-3" />
      Pending
    </span>
  )
}

export default function DnsRecordsModal({
  isOpen,
  onClose,
  domain,
  contextLabel,
  isLoading,
}: DnsRecordsModalProps) {
  const records = parsePayload<DnsRecordPayload>(domain?.dnsRecords, {})
  const status = parsePayload<DnsStatusPayload>(domain?.dnsStatus, {})
  const provisionSteps = Array.isArray(status.provisionSteps)
    ? (status.provisionSteps as Array<{
        step?: string
        success?: boolean
        error?: string
        detail?: string
      }>)
    : []

  type RecordRow = {
    type: string
    displayType: string
    host: string
    value: string
    statusKey?: string
  }

  const rows: RecordRow[] = domain
    ? [
        ...(records.nameservers?.map((nameserver) => ({
          type: 'NS',
          displayType: 'NS',
          host: domain.name,
          value: nameserver.host ?? '',
          statusKey: undefined,
        })) ?? []),
        {
          type: 'A',
          displayType: 'A',
          host: records.a?.host || domain.name,
          value: records.a?.value || 'Not stored yet',
          statusKey: undefined,
        },
        ...(records.aaaa?.values?.map((value) => ({
          type: 'AAAA',
          displayType: 'AAAA',
          host: records.aaaa?.host || domain.name,
          value,
          statusKey: undefined,
        })) ?? []),
        ...(records.mx?.map((mx) => ({
          type: 'MX',
          displayType: 'MX',
          host: domain.name,
          value: `${mx.priority ?? 10} ${mx.host ?? ''}`.trim(),
          statusKey: undefined,
        })) ?? []),
        ...(records.urlForwarding
          ? [
              {
                type: records.urlForwarding.dnsTarget?.type || 'URL',
                displayType: 'FORWARD',
                host: (records.urlForwarding.hosts ?? [domain.name]).join(', '),
                value:
                  records.urlForwarding.target ||
                  'Forwarding target not stored yet',
                statusKey: 'urlForwarding',
              },
            ]
          : []),
        {
          type: 'TXT',
          displayType: 'SPF',
          host: domain.name,
          value: records.spf || 'SPF not stored yet',
          statusKey: 'spf',
        },
        {
          type: 'TXT',
          displayType: 'DKIM',
          host: fqdn(records.dkim?.host, domain.name),
          value: records.dkim?.publicKey
            ? `v=DKIM1; h=sha256; k=rsa; p=${records.dkim.publicKey}`
            : 'DKIM not stored yet',
          statusKey: 'dkim',
        },
        {
          type: 'TXT',
          displayType: 'DMARC',
          host: `_dmarc.${domain.name}`,
          value: records.dmarc || 'DMARC not stored yet',
          statusKey: 'dmarc',
        },
      ]
    : []

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={domain ? `DNS records for ${domain.name}` : 'DNS records'}
      subtitle={
        contextLabel
          ? `Mapped from ${contextLabel} to the authoritative DNS zone.`
          : 'Generated authoritative DNS records for this domain.'
      }
      className="max-w-2xl"
    >
      <div className="max-h-[calc(100vh-12rem)] space-y-5 overflow-y-auto pr-1">
        {isLoading ? (
          <div className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
            Loading DNS records...
          </div>
        ) : !domain ? (
          <div className="rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
            Select a domain or inbox to inspect DNS.
          </div>
        ) : (
          <>
            {/* Domain metadata strip */}
            <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-border bg-border">
              <div className="bg-card px-4 py-3">
                <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Client
                </p>
                <p className="mt-1 truncate text-sm font-semibold text-foreground">
                  {domain.clientName || 'Unassigned'}
                </p>
              </div>
              <div className="bg-card px-4 py-3">
                <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Server
                </p>
                <p className="mt-1 truncate text-sm font-semibold text-foreground">
                  {domain.serverName || domain.serverId}
                </p>
              </div>
              <div className="bg-card px-4 py-3">
                <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  Nameservers
                </p>
                <p className="mt-1 truncate text-sm font-semibold text-foreground">
                  {domain.nameserverSummary ||
                    records.nameservers
                      ?.map((nameserver) => nameserver.host)
                      .filter(Boolean)
                      .join(', ') ||
                    'Platform defaults'}
                </p>
              </div>
            </div>

            {/* DNS record cards */}
            <div className="space-y-2">
              {rows.map((row, index) => {
                const verification = row.statusKey
                  ? verificationFor(status, row.statusKey)
                  : null
                return (
                  <div
                    key={`${row.type}-${row.host}-${index}`}
                    className="group rounded-lg border border-border bg-card transition-colors hover:border-border/80"
                  >
                    {/* Record header */}
                    <div className="flex items-center justify-between border-b border-border/50 px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <RecordTypeBadge recordType={row.displayType} />
                        <span className="font-mono text-xs text-muted-foreground">
                          {row.type !== row.displayType
                            ? `${row.type} record`
                            : ''}
                        </span>
                      </div>
                      <VerificationBadge verification={verification} />
                    </div>

                    {/* Record body */}
                    <div className="space-y-3 px-4 py-3">
                      <div>
                        <p className="mb-1 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                          Host
                        </p>
                        <p className="font-mono text-sm text-foreground">
                          {row.host}
                        </p>
                      </div>
                      <div>
                        <p className="mb-1 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                          Value
                        </p>
                        <TruncatedValue value={row.value} />
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Provisioning steps */}
            {provisionSteps.length > 0 && (
              <div className="rounded-lg border border-border bg-card">
                <div className="border-b border-border/50 px-4 py-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-foreground">
                    Provisioning
                  </p>
                </div>
                <div className="grid gap-px bg-border sm:grid-cols-2">
                  {provisionSteps.map((step, index) => (
                    <div
                      key={`${step.step}-${index}`}
                      className="flex items-center justify-between bg-card px-4 py-2.5 text-sm"
                    >
                      <span className="capitalize text-foreground">
                        {step.step?.replaceAll('_', ' ') || 'step'}
                      </span>
                      {step.success ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                          <CheckCircle className="h-3.5 w-3.5" />
                          OK
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-xs font-medium text-red-600"
                          title={step.error || step.detail}
                        >
                          <AlertCircle className="h-3.5 w-3.5" />
                          Failed
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
