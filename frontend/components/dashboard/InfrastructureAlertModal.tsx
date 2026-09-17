'use client'

import { useCallback, useMemo, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  useInfrastructureAlerts,
  type InfrastructureAlert,
} from '@/hooks/api/useInfrastructureAlerts'

/**
 * Infrastructure warning shown once per day on login.
 *
 * This exists because the sending platform's own dashboard reported ~0% bounce
 * while Google was rejecting a third of outbound: the sequencer only sees its
 * SMTP handoff to our relay, and the rejections arrive hours later as delivery
 * notices it never reads. The estate degraded for five weeks with nothing on
 * screen. The modal is deliberately interruptive for that reason.
 */

const DISMISS_KEY = 'infra-alert-dismissed'

/**
 * A dismissal is scoped to the day *and* to what the alerts actually said, so
 * dismissing "30 Google bounces" does not also silence "900 Google bounces"
 * an hour later.
 */
const dismissalKey = (signatures: string[]) =>
  `${new Date().toISOString().slice(0, 10)}|${signatures.sort().join(',')}`

/**
 * localStorage read as an external store rather than an effect: the value is
 * not React state, and setting state from an effect here would cascade a
 * render every time the alert list identity changed.
 */
const dismissalListeners = new Set<() => void>()

const subscribeToDismissal = (onChange: () => void) => {
  dismissalListeners.add(onChange)
  window.addEventListener('storage', onChange)
  return () => {
    dismissalListeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

const readDismissal = (): string | null => {
  try {
    return window.localStorage.getItem(DISMISS_KEY)
  } catch {
    // Private window or blocked storage - the modal simply shows again.
    return null
  }
}

/** The server has no localStorage; render as not-dismissed and let hydration correct it. */
const readDismissalOnServer = (): string | null => null

const writeDismissal = (value: string) => {
  try {
    window.localStorage.setItem(DISMISS_KEY, value)
  } catch {
    // Ignored - worst case the modal shows again next load.
  }
  dismissalListeners.forEach((notify) => notify())
}

const severityStyles = {
  critical: {
    border: 'border-red-300 dark:border-red-900',
    chip: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
  },
  warning: {
    border: 'border-amber-300 dark:border-amber-900',
    chip: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  },
  info: {
    border: 'border-slate-300 dark:border-slate-700',
    chip: 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-200',
  },
} as const

function AlertRow({ alert }: { alert: InfrastructureAlert }) {
  const styles = severityStyles[alert.severity]

  return (
    <li className={`rounded-lg border ${styles.border} bg-white/60 p-3 dark:bg-black/20`}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium leading-snug text-foreground">
          {alert.title}
        </p>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${styles.chip}`}
        >
          {alert.metric}
        </span>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
        {alert.detail}
      </p>
      {alert.href && (
        <Link
          href={alert.href}
          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-amber-900 underline underline-offset-2 hover:opacity-80 dark:text-amber-200"
        >
          Investigate <ArrowRight className="h-3 w-3" />
        </Link>
      )}
    </li>
  )
}

export function InfrastructureAlertModal({
  organizationId,
}: {
  organizationId: string
}) {
  const { data } = useInfrastructureAlerts(organizationId)

  const storedDismissal = useSyncExternalStore(
    subscribeToDismissal,
    readDismissal,
    readDismissalOnServer,
  )

  const report = data?.data
  const alerts = useMemo(() => report?.alerts ?? [], [report])
  const currentKey = useMemo(
    () => dismissalKey(alerts.map((a) => a.signature)),
    [alerts],
  )

  const dismiss = useCallback(
    () => writeDismissal(currentKey),
    [currentKey],
  )

  if (alerts.length === 0 || storedDismissal === currentKey) return null

  const { reconciliation, windowHours } = report!

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="infra-alert-title"
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-amber-300 bg-amber-50 shadow-xl dark:border-amber-900 dark:bg-amber-950/40">
        <div className="flex items-start gap-3 border-b border-amber-200 px-5 py-4 dark:border-amber-900">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <h2
              id="infra-alert-title"
              className="text-base font-semibold text-amber-950 dark:text-amber-100"
            >
              Infrastructure issue detected
            </h2>
            <p className="mt-0.5 text-xs text-amber-900/80 dark:text-amber-200/70">
              Last {windowHours} hours &middot; measured from delivery notices
              your sending platform cannot see
            </p>
          </div>
          <button
            onClick={dismiss}
            aria-label="Dismiss"
            className="rounded p-1 text-amber-900/60 transition hover:bg-amber-100 hover:text-amber-950 dark:text-amber-200/60 dark:hover:bg-amber-900/40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="max-h-[50vh] space-y-2 overflow-y-auto px-5 py-4">
          {alerts.map((alert) => (
            <AlertRow key={alert.id} alert={alert} />
          ))}
        </ul>

        {/* The number the sequencer will not show you, stated plainly. */}
        <div className="border-t border-amber-200 px-5 py-3 dark:border-amber-900">
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: 'Sent', value: reconciliation.sends.toLocaleString() },
              {
                label: 'Rejected',
                value: reconciliation.bounces.toLocaleString(),
              },
              {
                label: 'Bounce rate',
                value: `${reconciliation.bounceRatePct}%`,
              },
            ].map((stat) => (
              <div key={stat.label}>
                <dt className="text-[11px] uppercase tracking-wide text-amber-900/60 dark:text-amber-200/50">
                  {stat.label}
                </dt>
                <dd className="text-sm font-semibold tabular-nums text-amber-950 dark:text-amber-100">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-amber-200 bg-amber-100/50 px-5 py-3 dark:border-amber-900 dark:bg-amber-950/30">
          <p className="text-xs text-amber-900/70 dark:text-amber-200/60">
            Shown once a day, and again if the numbers change materially.
          </p>
          <Button size="sm" variant="outline" onClick={dismiss}>
            Dismiss for today
          </Button>
        </div>
      </div>
    </div>
  )
}
