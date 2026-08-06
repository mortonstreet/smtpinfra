'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, Server } from 'lucide-react'
import {
  SERVER_LAUNCH_PROVIDER_OPTIONS,
  type ServerLaunchProviderId,
} from '@shared/types'
import Button from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import ServerProviderLogo from './ServerProviderLogo'

type LaunchServerMenuProps = {
  onLaunch: (providerId: ServerLaunchProviderId) => void
  className?: string
}

const CLOSE_DELAY_MS = 180

export default function LaunchServerMenu({
  onLaunch,
  className,
}: LaunchServerMenuProps) {
  const [open, setOpen] = useState(false)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSelectingProviderRef = useRef(false)

  const clearCloseTimer = useCallback(() => {
    if (!closeTimerRef.current) return
    clearTimeout(closeTimerRef.current)
    closeTimerRef.current = null
  }, [])

  const openMenu = useCallback(() => {
    clearCloseTimer()
    setOpen(true)
  }, [clearCloseTimer])

  const closeMenu = useCallback(() => {
    clearCloseTimer()
    setOpen(false)
  }, [clearCloseTimer])

  const scheduleClose = useCallback(() => {
    clearCloseTimer()
    closeTimerRef.current = setTimeout(() => {
      setOpen(false)
      closeTimerRef.current = null
    }, CLOSE_DELAY_MS)
  }, [clearCloseTimer])

  const handleProviderSelect = useCallback(
    (providerId: ServerLaunchProviderId) => {
      isSelectingProviderRef.current = true
      closeMenu()

      window.setTimeout(() => {
        onLaunch(providerId)
        isSelectingProviderRef.current = false
      }, 0)
    },
    [closeMenu, onLaunch],
  )

  useEffect(() => clearCloseTimer, [clearCloseTimer])

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn(
            'h-10 gap-2 bg-card px-4 text-foreground shadow-sm hover:bg-muted data-[state=open]:bg-muted',
            className,
          )}
          onPointerEnter={openMenu}
          onPointerLeave={scheduleClose}
        >
          <Server className="h-4 w-4" />
          Launch Server
          <ChevronDown
            className={cn(
              'h-4 w-4 text-muted-foreground transition-transform duration-150',
              open && 'rotate-180',
            )}
          />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        className="w-72 origin-top-right p-2 shadow-lg duration-100 data-[state=closed]:duration-75"
        onPointerEnter={openMenu}
        onPointerLeave={scheduleClose}
        onInteractOutside={closeMenu}
        onEscapeKeyDown={closeMenu}
        onCloseAutoFocus={(event) => {
          if (!isSelectingProviderRef.current) return
          event.preventDefault()
        }}
      >
        <DropdownMenuLabel className="px-2 py-1.5 text-xs font-medium uppercase text-muted-foreground">
          Launch Provider
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {SERVER_LAUNCH_PROVIDER_OPTIONS.map((provider) => (
          <DropdownMenuItem
            key={provider.id}
            onSelect={(event) => {
              event.preventDefault()
              handleProviderSelect(provider.id)
            }}
            className="flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2.5"
          >
            <ServerProviderLogo
              providerId={provider.id}
              size={28}
              className="h-7 w-7 rounded border border-border bg-background"
            />
            <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
              <span className="truncate font-medium">{provider.menuLabel}</span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[11px] font-medium',
                  provider.adapterStatus === 'verified'
                    ? 'bg-green-100 text-green-700'
                    : 'bg-blue-100 text-blue-700',
                )}
              >
                {provider.adapterStatus === 'verified' ? 'Ready' : 'Gated'}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
