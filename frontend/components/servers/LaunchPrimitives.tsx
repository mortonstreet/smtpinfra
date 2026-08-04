'use client'

import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Shared building blocks for the provider launch wizards, so the Hetzner and
 * Contabo flows stay visually identical. Provider-specific content (stage
 * lists, product cards, brand colour) lives in each modal.
 */

export type ProgressStageState = 'active' | 'done' | 'waiting' | 'failed'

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

export function Field({
  label,
  description,
  children,
}: {
  label: string
  description?: string
  children: ReactNode
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {description && (
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      )}
    </div>
  )
}

export function SummaryRow({
  label,
  value,
  strong,
}: {
  label: string
  value: ReactNode
  strong?: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-2 text-sm last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={cn(
          'text-right text-foreground',
          strong ? 'font-semibold' : 'font-medium',
        )}
      >
        {value}
      </span>
    </div>
  )
}

/** Selectable option card used for server types / products / regions. */
export function OptionCard({
  selected,
  disabled,
  accent,
  onClick,
  children,
}: {
  selected: boolean
  disabled?: boolean
  accent: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'rounded-lg border bg-card p-4 text-left transition-colors',
        !disabled && 'hover:border-foreground/30',
        disabled && 'cursor-not-allowed opacity-45',
        selected && 'bg-primary/5',
      )}
      style={selected && !disabled ? { borderColor: accent } : undefined}
    >
      {children}
    </button>
  )
}
