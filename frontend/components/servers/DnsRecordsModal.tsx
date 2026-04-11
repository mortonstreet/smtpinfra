'use client'

import { AlertCircle, CheckCircle, Copy } from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import type { Domain } from '@/hooks/api/useServers'
import { toast } from 'sonner'

type DnsRecordPayload = {
  a?: { host?: string; value?: string }
  nameservers?: Array<{ host?: string; ip?: string }>
  mx?: Array<{ priority?: number; host?: string }>
  spf?: string
  dkim?: {
    selector?: string
    publicKey?: string
    host?: string
  }
  dmarc?: string
}

type DnsStatusPayload = Record<
  string,
  | {
      verified?: boolean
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
    record?: string
    error?: string
    checkedAt?: string
  }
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

  const rows = domain
    ? [
        ...(records.nameservers?.map((nameserver) => ({
          type: 'NS',
          host: domain.name,
          value: nameserver.host ?? '',
          statusKey: undefined,
        })) ?? []),
        {
          type: 'A',
          host: records.a?.host || domain.name,
          value: records.a?.value || 'Not stored yet',
          statusKey: undefined,
        },
        ...(records.mx?.map((mx) => ({
          type: 'MX',
          host: domain.name,
          value: `${mx.priority ?? 10} ${mx.host ?? ''}`.trim(),
          statusKey: undefined,
        })) ?? []),
        {
          type: 'TXT',
          host: domain.name,
          value: records.spf || 'SPF not stored yet',
          statusKey: 'spf',
        },
        {
          type: 'TXT',
          host: fqdn(records.dkim?.host, domain.name),
          value: records.dkim?.publicKey
            ? `v=DKIM1; h=sha256; k=rsa; p=${records.dkim.publicKey}`
            : 'DKIM not stored yet',
          statusKey: 'dkim',
        },
        {
          type: 'TXT',
          host: `_dmarc.${domain.name}`,
          value: records.dmarc || 'DMARC not stored yet',
          statusKey: 'dmarc',
        },
      ]
    : []

  const copyRecord = async (value: string) => {
    await navigator.clipboard.writeText(value)
    toast.success('Record copied')
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={domain ? `DNS records for ${domain.name}` : 'DNS records'}
      subtitle={
        contextLabel
          ? `Mapped from ${contextLabel} to the domain PowerDNS zone.`
          : 'Generated PowerDNS zone records for this domain.'
      }
      className="max-w-4xl"
    >
      <div className="max-h-[calc(100vh-12rem)] space-y-4 overflow-y-auto pr-1">
        {isLoading ? (
          <div className="rounded-lg border border-border p-6 text-sm text-muted-foreground">
            Loading DNS records...
          </div>
        ) : !domain ? (
          <div className="rounded-lg border border-border p-6 text-sm text-muted-foreground">
            Select a domain or inbox to inspect DNS.
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Client
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  {domain.clientName || 'Unassigned'}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Server
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  {domain.serverName || domain.serverId}
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Nameservers
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  {domain.nameserverSummary ||
                    records.nameservers
                      ?.map((nameserver) => nameserver.host)
                      .filter(Boolean)
                      .join(', ') ||
                    'Platform defaults'}
                </p>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-border">
              <table className="w-full">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-medium uppercase text-muted-foreground">
                      Type
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium uppercase text-muted-foreground">
                      Host
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium uppercase text-muted-foreground">
                      Value
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium uppercase text-muted-foreground">
                      Check
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium uppercase text-muted-foreground">
                      Copy
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const verification = row.statusKey
                      ? verificationFor(status, row.statusKey)
                      : null
                    return (
                      <tr
                        key={`${row.type}-${row.host}-${index}`}
                        className="border-t border-border align-top"
                      >
                        <td className="px-3 py-3 text-sm font-medium text-foreground">
                          {row.type}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs text-foreground">
                          {row.host}
                        </td>
                        <td className="max-w-xl px-3 py-3 font-mono text-xs text-muted-foreground">
                          <span className="break-all">{row.value}</span>
                        </td>
                        <td className="px-3 py-3">
                          {verification ? (
                            verification.verified ? (
                              <span className="inline-flex items-center gap-1 text-xs text-green-700">
                                <CheckCircle className="h-3.5 w-3.5" />
                                Verified
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 text-xs text-amber-700"
                                title={verification.error}
                              >
                                <AlertCircle className="h-3.5 w-3.5" />
                                Pending
                              </span>
                            )
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Generated
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => copyRecord(row.value)}
                            className="inline-flex rounded border border-border p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            title="Copy value"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {provisionSteps.length > 0 && (
              <div className="rounded-lg border border-border p-3">
                <p className="mb-2 text-sm font-medium text-foreground">
                  Provisioning
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {provisionSteps.map((step, index) => (
                    <div
                      key={`${step.step}-${index}`}
                      className="flex items-start justify-between gap-3 rounded border border-border px-3 py-2 text-sm"
                    >
                      <span className="text-foreground">
                        {step.step?.replaceAll('_', ' ') || 'step'}
                      </span>
                      <span
                        className={
                          step.success ? 'text-green-700' : 'text-red-700'
                        }
                        title={step.error || step.detail}
                      >
                        {step.success ? 'OK' : 'Failed'}
                      </span>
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
