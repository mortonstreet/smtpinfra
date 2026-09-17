'use client'

import { X } from 'lucide-react'
import {
  useBounceAttribution,
  type CulpritRow,
} from '@/hooks/api/useBounceAttribution'

/**
 * What is actually behind a provider's rejection rate.
 *
 * Answers the question an aggregate number cannot: every mailbox sends from the
 * same server, so when many fail at once, is that the IP's reputation or a
 * per-domain configuration fault? The discriminator is spread — uniform failure
 * across every domain on an IP is an IP verdict; a real domain fault is an
 * outlier above its peers. The verdict line states which, and the tables below
 * let you check that against the raw numbers and the messages themselves.
 */

const LAYER_COPY: Record<string, { title: string; tone: string }> = {
  ip: {
    title: 'The IP is the problem',
    tone: 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40',
  },
  domain: {
    title: 'Specific domains are the problem',
    tone: 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
  },
  mailbox: {
    title: 'Specific mailboxes are the problem',
    tone: 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
  },
  list: {
    title: 'The recipient list is the problem',
    tone: 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
  },
  unclear: {
    title: 'No single cause stands out',
    tone: 'border-border bg-muted/40',
  },
}

function CulpritTable({
  title,
  rows,
  showPeers,
  emptyNote,
}: {
  title: string
  rows: CulpritRow[]
  showPeers?: boolean
  emptyNote: string
}) {
  if (rows.length === 0) {
    return (
      <section>
        <h3 className="mb-1.5 text-xs font-semibold text-foreground">{title}</h3>
        <p className="text-xs text-muted-foreground">{emptyNote}</p>
      </section>
    )
  }

  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold text-foreground">{title}</h3>
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th className="px-2.5 py-1.5 text-left font-medium">Name</th>
              <th className="px-2.5 py-1.5 text-right font-medium">Rate</th>
              {showPeers && (
                <th className="px-2.5 py-1.5 text-right font-medium">
                  vs peers
                </th>
              )}
              <th className="px-2.5 py-1.5 text-right font-medium">Rejected</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="max-w-[16rem] truncate px-2.5 py-1.5 text-foreground">
                  {row.label}
                </td>
                <td className="px-2.5 py-1.5 text-right font-medium tabular-nums text-foreground">
                  {row.ratePct}%
                </td>
                {showPeers && (
                  <td className="px-2.5 py-1.5 text-right tabular-nums text-muted-foreground">
                    {row.peerRatePct > 0 ? `${row.excessVsPeers}x` : '—'}
                  </td>
                )}
                <td className="px-2.5 py-1.5 text-right tabular-nums text-muted-foreground">
                  {row.bounces.toLocaleString()} / {row.sends.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function ProviderDrilldown({
  organizationId,
  receiver,
  onClose,
}: {
  organizationId: string
  receiver: string
  onClose: () => void
}) {
  // "Other" is a bucket, not a receiver the API knows about.
  const apiReceiver = receiver === 'Other' ? null : receiver
  const { data, isLoading } = useBounceAttribution(
    organizationId,
    apiReceiver,
    true,
  )

  const report = data?.data
  const layer = report?.verdict.layer ?? 'unclear'
  const copy = LAYER_COPY[layer] ?? LAYER_COPY.unclear

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="drilldown-title"
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-3xl overflow-hidden rounded-xl border border-border bg-card shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2
              id="drilldown-title"
              className="text-base font-semibold text-foreground"
            >
              {receiver} rejections
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {report
                ? `${report.totals.bounces.toLocaleString()} of ${report.totals.sends.toLocaleString()} sent in the last ${Math.round(report.windowHours / 24)} days · ${report.totals.ratePct}%`
                : 'Loading…'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {isLoading || !report ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-md bg-muted/40" />
            ))}
          </div>
        ) : (
          <div className="max-h-[70vh] space-y-5 overflow-y-auto p-5">
            <div className={`rounded-lg border p-3 ${copy.tone}`}>
              <p className="text-sm font-semibold text-foreground">
                {copy.title}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {report.verdict.confidence} confidence
                </span>
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {report.verdict.summary}
              </p>
            </div>

            <CulpritTable
              title="Sending IPs"
              rows={report.ips}
              emptyNote="No IP has enough volume to rank."
            />

            <CulpritTable
              title="Domains — rate against other domains on the same IP"
              rows={report.domains.slice(0, 10)}
              showPeers
              emptyNote="No domain has enough volume to rank."
            />

            <CulpritTable
              title="Mailboxes"
              rows={report.mailboxes.slice(0, 10)}
              emptyNote="No mailbox has enough volume to rank."
            />

            <section>
              <h3 className="mb-1.5 text-xs font-semibold text-foreground">
                The actual rejected messages
              </h3>
              {report.samples.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No rejections recorded in this window.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {report.samples.slice(0, 10).map((sample) => (
                    <li
                      key={sample.id}
                      className="rounded-lg border border-border p-2.5"
                    >
                      <p className="truncate text-xs text-foreground">
                        <span className="font-medium">{sample.inboxEmail}</span>
                        <span className="mx-1 text-muted-foreground">→</span>
                        <span className="text-muted-foreground">
                          {sample.recipient ?? 'unknown recipient'}
                        </span>
                      </p>
                      <p className="mt-1 break-words font-mono text-[11px] leading-relaxed text-muted-foreground">
                        {sample.code} {sample.reason ? `· ${sample.reason}` : ''}
                        {sample.diagnostic ? ` — ${sample.diagnostic}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
