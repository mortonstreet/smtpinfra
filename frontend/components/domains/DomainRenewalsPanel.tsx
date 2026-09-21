'use client'

import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  CreditCard,
  Lock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import {
  useDomainRegistrations,
  useDomainRegistrationSummary,
  useSyncDomainRegistrations,
  type DomainRegistration,
  type DomainRiskLevel,
} from '@/hooks/api/useInfrastructure'
import { toast } from 'sonner'

/**
 * Registrar expiry and renewal state.
 *
 * The data behind this was always reachable — the registrar returns
 * `expireDate` and `autoRenew` on every listing — but nothing rendered it and
 * nothing stored it, so thirteen domains lapsed on 2026-09-10 and fifty-two
 * mailboxes were dark for eleven days before anyone connected the two.
 *
 * The one distinction this panel exists to draw: a domain that expired with
 * auto-renew ON is a failed payment, not a missed checkbox. Showing those two
 * states the same way sends someone to toggle a setting that was already right.
 */

const RISK_ORDER: DomainRiskLevel[] = [
  'expired',
  'critical',
  'warning',
  'unknown',
  'ok',
]

const RISK_STYLES: Record<DomainRiskLevel, string> = {
  expired: 'bg-destructive/10 text-destructive border-destructive/30',
  critical: 'bg-orange-500/10 text-orange-600 border-orange-500/30',
  warning: 'bg-amber-500/10 text-amber-600 border-amber-500/30',
  ok: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30',
  unknown: 'bg-muted text-muted-foreground border-border',
}

const RISK_LABELS: Record<DomainRiskLevel, string> = {
  expired: 'Expired',
  critical: 'Expires soon',
  warning: 'Upcoming',
  ok: 'Healthy',
  unknown: 'Unknown',
}

function formatDays(days: number | null) {
  if (days === null) return '—'
  if (days < 0) return `${Math.abs(days)}d ago`
  if (days === 0) return 'today'
  return `${days}d`
}

function formatDate(value: string | null) {
  if (!value) return '—'
  return new Date(value).toISOString().slice(0, 10)
}

/** Expired while auto-renew was on: the charge failed. */
function isRenewalFailure(reg: DomainRegistration) {
  return reg.riskLevel === 'expired' && reg.autoRenew
}

function StatTile({
  label,
  value,
  tone,
  hint,
}: {
  label: string
  value: number | string
  tone?: 'danger' | 'warn' | 'ok' | 'neutral'
  hint?: string
}) {
  const toneClass =
    tone === 'danger'
      ? 'text-destructive'
      : tone === 'warn'
        ? 'text-amber-600'
        : tone === 'ok'
          ? 'text-emerald-600'
          : 'text-foreground'

  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${toneClass}`}>
        {value}
      </div>
      {hint ? (
        <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
      ) : null}
    </div>
  )
}

export default function DomainRenewalsPanel() {
  const [riskFilter, setRiskFilter] = useState<DomainRiskLevel | 'at-risk'>(
    'at-risk',
  )
  // Defaults to the operational estate. The registrar account also holds parked
  // brands and side projects that expire harmlessly; showing them by default
  // buries the domains that carry mailboxes, which is the same failure this
  // panel exists to prevent, inverted.
  const [showParked, setShowParked] = useState(false)

  const { data: summary, isLoading: summaryLoading } =
    useDomainRegistrationSummary()
  const { data: registrations, isLoading: listLoading } =
    useDomainRegistrations({ inScope: showParked ? undefined : true })
  const sync = useSyncDomainRegistrations()

  const rows = useMemo(() => {
    const all = registrations ?? []
    const filtered =
      riskFilter === 'at-risk'
        ? all.filter((r) => r.riskLevel !== 'ok')
        : all.filter((r) => r.riskLevel === riskFilter)

    return [...filtered].sort((a, b) => {
      const byRisk =
        RISK_ORDER.indexOf(a.riskLevel) - RISK_ORDER.indexOf(b.riskLevel)
      if (byRisk !== 0) return byRisk
      return (a.daysToExpiry ?? Infinity) - (b.daysToExpiry ?? Infinity)
    })
  }, [registrations, riskFilter])

  const handleSync = async () => {
    try {
      await sync.mutateAsync({})
      toast.success('Registrar state refreshed')
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not reach the registrar',
      )
    }
  }

  const neverSynced = !summaryLoading && !summary?.lastSyncedAt

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card/40 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <CalendarClock className="h-4 w-4" />
            Renewals
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Renewal state for the domains this platform sends from, plus the
            Morton Street and RevCenter names held for later.
            {summary
              ? ` Tracking ${summary.total} of ${summary.totalAtRegistrar} in the registrar account.`
              : ''}
            {summary?.lastSyncedAt ? (
              <>
                {' '}
                Last checked {new Date(summary.lastSyncedAt).toLocaleString()}.
              </>
            ) : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setShowParked((v) => !v)}
            className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
              showParked
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border hover:bg-muted/50'
            }`}
            title="Parked brands and side projects are stored but never alerted on"
          >
            {showParked ? 'Showing all' : 'Tracked only'}
          </button>
          <button
            type="button"
            onClick={handleSync}
            disabled={sync.isPending}
            className="flex shrink-0 items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm transition-colors hover:bg-muted/50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${sync.isPending ? 'animate-spin' : ''}`}
            />
            {sync.isPending ? 'Checking…' : 'Check now'}
          </button>
        </div>
      </div>

      {neverSynced ? (
        <div className="rounded-lg border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
          No registrar data yet. Run{' '}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">
            pnpm --filter backend cli:sync-domains
          </code>{' '}
          or press “Check now”. After that it refreshes itself daily.
        </div>
      ) : null}

      {/*
        Called out above the grid, not inside it. An expired domain with
        auto-renew on is the only number here that names a cause rather than a
        count, and it points at a payment method rather than at this platform.
      */}
      {summary && summary.renewalFailures > 0 ? (
        <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
          <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className="text-sm">
            <span className="font-medium text-destructive">
              {summary.renewalFailures} domain
              {summary.renewalFailures === 1 ? '' : 's'} expired with auto-renew
              on.
            </span>{' '}
            <span className="text-muted-foreground">
              The renewal charge failed — check the payment method on the
              registrar account. Turning auto-renew on again will not fix it.
            </span>
          </div>
        </div>
      ) : null}

      {summary ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatTile
            label="Expired"
            value={summary.byRisk.expired}
            tone={summary.byRisk.expired ? 'danger' : 'neutral'}
          />
          <StatTile
            label={`Within ${14}d`}
            value={summary.byRisk.critical}
            tone={summary.byRisk.critical ? 'danger' : 'neutral'}
          />
          <StatTile
            label="Within 30d"
            value={summary.byRisk.warning}
            tone={summary.byRisk.warning ? 'warn' : 'neutral'}
          />
          <StatTile
            label="Auto-renew off"
            value={summary.autoRenewOff}
            tone={summary.autoRenewOff ? 'warn' : 'neutral'}
          />
          <StatTile
            label="Mailboxes at risk"
            value={summary.mailboxesAtRisk}
            tone={summary.mailboxesAtRisk ? 'danger' : 'neutral'}
            hint="on expired or soon-expiring domains"
          />
          <StatTile
            label="Next expiry"
            value={
              summary.nextExpiry
                ? formatDays(summary.nextExpiry.daysToExpiry)
                : '—'
            }
            hint={summary.nextExpiry?.domain}
          />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {(['at-risk', ...RISK_ORDER] as const).map((level) => {
          const count =
            level === 'at-risk'
              ? (summary?.total ?? 0) - (summary?.byRisk.ok ?? 0)
              : (summary?.byRisk[level] ?? 0)
          return (
            <button
              key={level}
              type="button"
              onClick={() => setRiskFilter(level)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                riskFilter === level
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border text-muted-foreground hover:bg-muted/50'
              }`}
            >
              {level === 'at-risk' ? 'Needs attention' : RISK_LABELS[level]}{' '}
              <span className="tabular-nums">({count})</span>
            </button>
          )
        })}
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Domain</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Expires</th>
              <th className="px-3 py-2 font-medium">In</th>
              <th className="px-3 py-2 font-medium">Auto-renew</th>
              <th className="px-3 py-2 font-medium">Config</th>
              <th className="px-3 py-2 font-medium">Mailboxes</th>
            </tr>
          </thead>
          <tbody>
            {listLoading ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  {riskFilter === 'at-risk'
                    ? 'Nothing needs attention — every domain is more than 30 days out.'
                    : 'No domains in this bucket.'}
                </td>
              </tr>
            ) : (
              rows.map((reg) => (
                <tr
                  key={reg.id}
                  className="border-t border-border hover:bg-muted/20"
                >
                  <td className="px-3 py-2">
                    <div className="font-medium text-foreground">
                      {reg.domain}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {!reg.inScope
                        ? `parked — ${reg.scopeReason}, not alerted on`
                        : !reg.domainId
                          ? reg.scopeReason
                          : null}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${RISK_STYLES[reg.riskLevel]}`}
                    >
                      {reg.riskLevel === 'expired' ? (
                        <XCircle className="h-3 w-3" />
                      ) : reg.riskLevel === 'critical' ||
                        reg.riskLevel === 'warning' ? (
                        <AlertTriangle className="h-3 w-3" />
                      ) : null}
                      {RISK_LABELS[reg.riskLevel]}
                    </span>
                  </td>
                  <td className="px-3 py-2 tabular-nums text-muted-foreground">
                    {formatDate(reg.expiresAt)}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {formatDays(reg.daysToExpiry)}
                  </td>
                  <td className="px-3 py-2">
                    {isRenewalFailure(reg) ? (
                      <span className="inline-flex items-center gap-1 text-xs text-destructive">
                        <CreditCard className="h-3 w-3" />
                        charge failed
                      </span>
                    ) : reg.autoRenew ? (
                      <span className="text-xs text-emerald-600">on</span>
                    ) : (
                      <span className="text-xs text-amber-600">off</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <span
                        title={
                          reg.securityLock
                            ? 'Transfer lock on'
                            : 'Transfer lock OFF'
                        }
                      >
                        <Lock
                          className={`h-3.5 w-3.5 ${reg.securityLock ? 'text-emerald-600' : 'text-amber-600'}`}
                        />
                      </span>
                      <span
                        title={
                          reg.whoisPrivacy
                            ? 'WHOIS privacy on'
                            : 'WHOIS privacy OFF'
                        }
                      >
                        <ShieldCheck
                          className={`h-3.5 w-3.5 ${reg.whoisPrivacy ? 'text-emerald-600' : 'text-muted-foreground'}`}
                        />
                      </span>
                      {reg.nameserversSyncedAt ? (
                        <span
                          className="text-xs"
                          title={reg.nameservers.join(', ')}
                        >
                          {reg.nameservers.length} NS
                        </span>
                      ) : (
                        <span
                          className="text-xs text-muted-foreground/60"
                          title="Nameservers have not been fetched — they cost one registrar call each, so they are not part of the daily sweep."
                        >
                          NS not checked
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 tabular-nums text-muted-foreground">
                    {reg.inboxCount || '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
