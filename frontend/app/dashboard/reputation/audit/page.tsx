'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  ChevronDown,
  Download,
  FileSearch,
  Loader2,
  RotateCcw,
} from 'lucide-react'
import { toast } from 'sonner'
import type { DomainAuditReport } from '@shared/types/src'
import { Button } from '@/components/ui/button'
import { BaseInput } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useDomainAudit } from '@/hooks/api/useReputation'
import { useActiveOrganization } from '@/hooks/useActiveOrganization'
import { cn } from '@/lib/utils'
import {
  MAX_AUDIT_DOMAINS,
  SEVERITY,
  STATUS,
  blocklistCell,
  dkimCell,
  dmarcCell,
  expiresCell,
  formatDate,
  mailHostLabel,
  parseDomainList,
  spfCell,
  statusTone,
  zoneResult,
  type Cell,
  type Tone,
} from '@/lib/domain-audit-format'
import { downloadAuditPdf } from '@/components/reputation/audit/downloadAuditPdf'

const TONE_TEXT: Record<Tone, string> = {
  bad: 'text-red-600 font-medium',
  warn: 'text-amber-700',
  good: 'text-emerald-700',
  muted: 'text-muted-foreground',
  plain: 'text-foreground',
}

const TONE_PILL: Record<Tone, string> = {
  bad: 'border-red-200 bg-red-50 text-red-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-800',
  good: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  muted: 'border-border bg-muted text-muted-foreground',
  plain: 'border-border bg-muted text-foreground',
}

const TONE_BAR: Record<Tone, string> = {
  bad: 'border-t-red-600',
  warn: 'border-t-amber-500',
  good: 'border-t-emerald-600',
  muted: 'border-t-border',
  plain: 'border-t-foreground',
}

// Remembered per browser so the agency name does not need retyping.
const PREPARED_BY_KEY = 'domain-audit:prepared-by'

function MonoLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
      {children}
    </span>
  )
}

function CellLines({ value }: { value: Cell }) {
  return (
    <div className="space-y-0.5">
      {value.lines.map((line, i) => (
        <div key={i} className={cn('whitespace-nowrap', TONE_TEXT[line.tone])}>
          {line.text}
        </div>
      ))}
    </div>
  )
}

export default function DomainAuditPage() {
  const { activeOrganization } = useActiveOrganization()
  const audit = useDomainAudit()
  const [input, setInput] = useState('')
  const [preparedFor, setPreparedFor] = useState('')
  const [preparedBy, setPreparedBy] = useState('')
  const [report, setReport] = useState<DomainAuditReport | null>(null)
  const [isDownloading, setIsDownloading] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PREPARED_BY_KEY)
      if (saved) setPreparedBy(saved)
    } catch {
      // Storage can be unavailable (private mode); the org name still applies.
    }
  }, [])

  useEffect(() => {
    if (!preparedBy && activeOrganization?.name) setPreparedBy(activeOrganization.name)
  }, [activeOrganization?.name, preparedBy])

  useEffect(() => {
    if (!audit.isPending) return
    const started = Date.now()
    setElapsed(0)
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [audit.isPending])

  const parsed = useMemo(() => parseDomainList(input), [input])
  const tooMany = parsed.valid.length > MAX_AUDIT_DOMAINS
  const canRun = parsed.valid.length > 0 && !tooMany && !audit.isPending && !!activeOrganization?.id

  const run = async () => {
    try {
      window.localStorage.setItem(PREPARED_BY_KEY, preparedBy.trim())
    } catch {
      // Non-essential.
    }
    try {
      const result = await audit.mutateAsync({
        domains: parsed.valid,
        preparedFor: preparedFor.trim() || null,
        preparedBy: preparedBy.trim() || activeOrganization?.name || null,
      })
      setReport(result)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The audit failed')
    }
  }

  const download = async () => {
    if (!report) return
    setIsDownloading(true)
    try {
      await downloadAuditPdf(report)
    } catch (error) {
      toast.error(error instanceof Error ? `Could not build the PDF: ${error.message}` : 'Could not build the PDF')
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 py-4 sm:py-6">
      <div className="space-y-3">
        <Link
          href="/dashboard/reputation"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> Reputation
        </Link>
        <div className="space-y-1">
          <MonoLabel>Reputation · Client audit</MonoLabel>
          <h1 className="font-mono text-2xl font-semibold tracking-tight">Domain deliverability audit</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Paste any domains, including ones that aren&apos;t in your inventory. We check them against
            every blocklist the monitor uses, review SPF, DKIM and DMARC, read their registration, and
            give you a branded PDF to hand to the client. Nothing is saved.
          </p>
        </div>
      </div>

      <section className="grid gap-4 rounded-lg border border-border bg-card p-4 sm:p-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-2">
          <div className="flex items-end justify-between">
            <Label htmlFor="audit-domains">Domains</Label>
            <span className={cn('font-mono text-[11px]', tooMany ? 'text-red-600' : 'text-muted-foreground')}>
              {parsed.valid.length} / {MAX_AUDIT_DOMAINS}
              {parsed.invalid.length > 0 && ` · ${parsed.invalid.length} ignored`}
            </span>
          </div>
          <Textarea
            id="audit-domains"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={'example.com\nexample-jobs.com\nhttps://www.example.net'}
            className="min-h-[190px] font-mono text-xs"
            spellCheck={false}
          />
          {parsed.invalid.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Not a domain, ignored: <span className="font-mono">{parsed.invalid.slice(0, 6).join(', ')}</span>
              {parsed.invalid.length > 6 && ` and ${parsed.invalid.length - 6} more`}
            </p>
          )}
          {tooMany && (
            <p className="text-xs text-red-600">
              An audit takes up to {MAX_AUDIT_DOMAINS} domains. Split the list and run it in batches.
            </p>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <div className="space-y-2">
            <Label htmlFor="audit-for">Prepared for</Label>
            <BaseInput
              id="audit-for"
              value={preparedFor}
              onChange={(e) => setPreparedFor(e.target.value)}
              placeholder="Client name"
              maxLength={120}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="audit-by">Prepared by</Label>
            <BaseInput
              id="audit-by"
              value={preparedBy}
              onChange={(e) => setPreparedBy(e.target.value)}
              placeholder="Your company"
              maxLength={120}
            />
            <p className="text-[11px] text-muted-foreground">Printed as the brand at the top of the PDF.</p>
          </div>
          <Button onClick={run} disabled={!canRun} className="mt-auto w-full">
            {audit.isPending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" /> Auditing… {elapsed}s
              </>
            ) : (
              <>
                <FileSearch className="mr-2 size-4" /> Run audit
              </>
            )}
          </Button>
          {audit.isPending && (
            <p className="text-center text-[11px] text-muted-foreground">
              Usually about 5 seconds per domain. Keep this tab open.
            </p>
          )}
        </div>
      </section>

      {report && <AuditResults report={report} onDownload={download} isDownloading={isDownloading} onReset={() => setReport(null)} />}
    </div>
  )
}

function AuditResults({
  report,
  onDownload,
  isDownloading,
  onReset,
}: {
  report: DomainAuditReport
  onDownload: () => void
  isDownloading: boolean
  onReset: () => void
}) {
  const s = report.summary
  const now = new Date(report.generatedAt)
  const tiles: { value: string; label: string; tone: Tone }[] = [
    { value: `${s.domainsListed} / ${s.domains}`, label: 'domains on a blocklist', tone: s.domainsListed > 0 ? 'bad' : 'good' },
    s.domainsOnSpamhausDbl === null
      ? { value: '—', label: 'Spamhaus DBL not checked', tone: 'muted' }
      : { value: String(s.domainsOnSpamhausDbl), label: 'on Spamhaus DBL', tone: s.domainsOnSpamhausDbl > 0 ? 'bad' : 'good' },
    { value: `${s.mailIpsListed} / ${s.mailIps}`, label: 'mail server IPs listed', tone: s.mailIpsListed > 0 ? 'bad' : 'good' },
    { value: String(s.domainsWithoutDkim), label: 'domains with no DKIM key found', tone: s.domainsWithoutDkim > 0 ? 'warn' : 'good' },
  ]

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <MonoLabel>Results</MonoLabel>
          <h2 className="font-mono text-lg font-semibold tracking-tight">
            {report.preparedFor ? `${report.preparedFor} · ` : ''}
            {s.domains} {s.domains === 1 ? 'domain' : 'domains'}
          </h2>
          <p className="text-xs text-muted-foreground">
            Scanned {formatDate(report.generatedAt)} in {Math.round(report.durationMs / 1000)}s ·{' '}
            {s.domainZonesChecked} domain lists, {s.ipZonesChecked} IP lists, {s.ipsChecked} IPs
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onReset}>
            <RotateCcw className="mr-2 size-4" /> Clear
          </Button>
          <Button onClick={onDownload} disabled={isDownloading}>
            {isDownloading ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Download className="mr-2 size-4" />}
            Download PDF
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className={cn('rounded-md border border-border border-t-[3px] bg-card p-3', TONE_BAR[t.tone])}>
            <div className={cn('font-mono text-2xl font-semibold', TONE_TEXT[t.tone])}>{t.value}</div>
            <div className="mt-1 text-xs text-muted-foreground">{t.label}</div>
          </div>
        ))}
      </div>

      <section className="space-y-3">
        <MonoLabel>01 · Findings</MonoLabel>
        {report.findings.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to report: every domain passed every check that answered.</p>
        ) : (
          <ol className="divide-y divide-border rounded-lg border border-border bg-card">
            {report.findings.map((f) => (
              <li key={f.id} className="flex gap-3 p-4">
                <span className={cn('h-fit shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider', TONE_PILL[SEVERITY[f.severity].tone])}>
                  {SEVERITY[f.severity].label}
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-semibold">{f.title}</div>
                  <p className="text-sm text-muted-foreground">{f.detail}</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {f.domains.map((d) => (
                      <span key={d} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                        {d}
                      </span>
                    ))}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3">
        <MonoLabel>02 · Domain scorecard</MonoLabel>
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr>
                {['Domain', 'Mail host', 'Blocklists', 'SPF', 'DMARC', 'DKIM', 'Expires', 'Status'].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.domains.map((d) => (
                <tr key={d.domain} className="align-top">
                  <td className="px-3 py-2.5 font-mono font-medium">{d.domain}</td>
                  <td className="px-3 py-2.5">{mailHostLabel(d.mailHost)}</td>
                  <td className="px-3 py-2.5"><CellLines value={blocklistCell(d, report.zones)} /></td>
                  <td className="px-3 py-2.5"><CellLines value={spfCell(d)} /></td>
                  <td className="px-3 py-2.5"><CellLines value={dmarcCell(d)} /></td>
                  <td className="px-3 py-2.5"><CellLines value={dkimCell(d)} /></td>
                  <td className="px-3 py-2.5 font-mono"><CellLines value={expiresCell(d, now)} /></td>
                  <td className="px-3 py-2.5">
                    <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium', TONE_PILL[statusTone(d, report)])}>
                      {STATUS[d.status].label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <MonoLabel>03 · Coverage</MonoLabel>
        <details className="group rounded-lg border border-border bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between p-4 text-sm">
            <span>
              {report.zones.filter((z) => z.availability !== 'unavailable').length} of {report.zones.length} blocklists
              answered · {report.ips.length} IPs checked
            </span>
            <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full text-xs">
              <thead className="bg-muted/60 text-left font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Blocklist</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Covers</th>
                  <th className="px-3 py-2 font-medium">Test entry</th>
                  <th className="px-3 py-2 font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.zones.map((z) => (
                  <tr key={z.name}>
                    <td className="px-3 py-2 font-medium">{z.name}</td>
                    <td className="px-3 py-2 text-muted-foreground">{z.targetType === 'ip' ? 'IP' : 'Domain'}</td>
                    <td className="px-3 py-2 text-muted-foreground">{z.description}</td>
                    <td className="px-3 py-2">
                      {z.availability === 'verified' ? (
                        <span className="text-emerald-700">Verified</span>
                      ) : z.availability === 'unverified' ? (
                        <span className="text-muted-foreground">None published</span>
                      ) : (
                        <span className="text-amber-700">{z.unavailableReason ?? 'Unavailable'}</span>
                      )}
                    </td>
                    <td className="px-3 py-2"><CellLines value={zoneResult(z)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </div>
  )
}
