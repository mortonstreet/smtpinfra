"use client"

import * as React from "react"
import { Check, ChevronDown, Search } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

export interface SearchSelectOption {
  value: string
  label: string
  description?: string
}

interface SearchSelectProps {
  value?: string
  selectedLabel?: string
  options: SearchSelectOption[]
  onValueChange: (value: string | undefined, option?: SearchSelectOption) => void
  searchValue: string
  onSearchChange: (value: string) => void
  placeholder: string
  searchPlaceholder?: string
  emptyMessage?: string
  allLabel?: string
  loading?: boolean
  disabled?: boolean
  className?: string
}

export function SearchSelect({
  value,
  selectedLabel,
  options,
  onValueChange,
  searchValue,
  onSearchChange,
  placeholder,
  searchPlaceholder = "Search...",
  emptyMessage = "No matches",
  allLabel,
  loading,
  disabled,
  className,
}: SearchSelectProps) {
  const [open, setOpen] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const currentOption = options.find((option) => option.value === value)
  const label = (currentOption?.label ?? selectedLabel) || placeholder

  React.useEffect(() => {
    if (!open) return
    const id = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(id)
  }, [open])

  const selectOption = (option?: SearchSelectOption) => {
    onValueChange(option?.value, option)
    onSearchChange("")
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40 disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {label}
          </span>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
        <div className="border-b border-border p-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={inputRef}
              value={searchValue}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={searchPlaceholder}
              className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        <div className="max-h-64 overflow-y-auto p-1">
          {allLabel && (
            <button
              type="button"
              onClick={() => selectOption()}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-sm hover:bg-muted"
            >
              <span className="flex h-4 w-4 items-center justify-center">
                {!value && <Check className="h-4 w-4" />}
              </span>
              <span className="truncate">{allLabel}</span>
            </button>
          )}

          {loading ? (
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">
              Loading...
            </div>
          ) : options.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-muted-foreground">
              {emptyMessage}
            </div>
          ) : (
            options.map((option) => (
              <button
                type="button"
                key={option.value}
                onClick={() => selectOption(option)}
                className="flex w-full items-start gap-2 rounded-sm px-2 py-2 text-left text-sm hover:bg-muted"
              >
                <span className="mt-0.5 flex h-4 w-4 items-center justify-center">
                  {value === option.value && <Check className="h-4 w-4" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-foreground">
                    {option.label}
                  </span>
                  {option.description && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {option.description}
                    </span>
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
