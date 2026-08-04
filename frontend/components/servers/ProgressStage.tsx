'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export type ProgressStageState = 'active' | 'done' | 'waiting' | 'failed'

/**
 * Shared provisioning-stage row used by both the Hetzner and Contabo launch
 * wizards. The stage lists themselves stay with each provider, since the two
 * flows have genuinely different steps.
 */
export function ProgressStage({
  label,
  detail,
  state,
}: {
  label: string
  detail: string
  state: ProgressStageState
}) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-lg border px-3 py-2 transition-all duration-300',
        state === 'active' && 'border-primary bg-primary/5 opacity-100',
        state === 'done' && 'border-green-200 bg-green-50 opacity-70',
        state === 'waiting' && 'border-border bg-card opacity-45',
        state === 'failed' && 'border-destructive/30 bg-destructive/5',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          state === 'done' && 'bg-green-600 text-white',
          state === 'active' &&
            'animate-pulse bg-primary text-primary-foreground',
          state === 'waiting' && 'bg-muted text-muted-foreground',
          state === 'failed' && 'bg-destructive text-destructive-foreground',
        )}
      >
        {state === 'done' ? <Check className="h-3 w-3" /> : null}
      </span>
      <span>
        <span className="block text-sm font-medium text-foreground">
          {label}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {detail}
        </span>
      </span>
    </div>
  )
}

export default ProgressStage
