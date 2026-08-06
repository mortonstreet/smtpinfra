'use client'

import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Copy,
  Server as ServerIcon,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import type { Server as ServerType } from '@/hooks/api/useServers'
import { cn } from '@/lib/utils'
import Button from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

function toCount(value: unknown): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value)
        : 0

  return Number.isFinite(parsed) ? parsed : 0
}

const MANAGED_CLOUD_PROVIDERS = new Set([
  'hetzner',
  'contabo',
  'vultr',
  'rarecloud',
  'ovhcloud',
])

const isManagedCloudProvider = (provider?: string | null) =>
  Boolean(provider && MANAGED_CLOUD_PROVIDERS.has(provider))

type ServerDeleteConfirmModalProps = {
  isOpen: boolean
  onClose: () => void
  servers: ServerType[]
  isPending?: boolean
  onConfirm: (servers: ServerType[]) => Promise<void>
}

export default function ServerDeleteConfirmModal({
  isOpen,
  onClose,
  servers,
  isPending = false,
  onConfirm,
}: ServerDeleteConfirmModalProps) {
  const [confirmationText, setConfirmationText] = useState('')
  const [copiedConfirmationTarget, setCopiedConfirmationTarget] =
    useState(false)

  const managedServers = useMemo(
    () => servers.filter((server) => isManagedCloudProvider(server.provider)),
    [servers],
  )
  const unmanagedServers = useMemo(
    () => servers.filter((server) => !isManagedCloudProvider(server.provider)),
    [servers],
  )
  const blockedServers = useMemo(
    () =>
      managedServers.filter((server) => {
        return toCount(server.domainCount) > 0 || toCount(server.inboxCount) > 0
      }),
    [managedServers],
  )
  const confirmationTarget =
    servers.length === 1
      ? (servers[0]?.hostname ?? '')
      : `delete ${servers.length} servers`
  const confirmationMatches =
    confirmationText.trim().toLowerCase() === confirmationTarget.toLowerCase()
  const hasBlockers = blockedServers.length > 0
  const hasContaboServers = managedServers.some(
    (server) => server.provider === 'contabo',
  )

  const title =
    servers.length === 1
      ? isManagedCloudProvider(servers[0]?.provider)
        ? 'Deprovision server'
        : 'Delete server'
      : managedServers.length === servers.length
        ? 'Deprovision servers'
        : 'Delete servers'

  const description =
    managedServers.length > 0 && unmanagedServers.length > 0
      ? 'Managed cloud servers will use provider deprovision. Unmanaged servers in this selection will be removed from inventory only.'
      : managedServers.length > 0
        ? hasContaboServers
          ? 'Managed cloud servers will use provider deprovision. Contabo cancellation takes effect at the end of the paid term, then DNS/glue and inventory are cleaned up.'
          : 'This removes the live VPS, helper DNS/glue records, and then the inventory record.'
        : 'This removes the selected server records from inventory.'

  const handleConfirm = async () => {
    if (!confirmationMatches || hasBlockers || isPending) return
    await onConfirm(servers)
    setConfirmationText('')
  }

  const copyConfirmationTarget = async () => {
    if (!confirmationTarget || isPending) return

    setConfirmationText(confirmationTarget)

    try {
      await navigator.clipboard.writeText(confirmationTarget)
      setCopiedConfirmationTarget(true)
      toast.success(
        servers.length === 1
          ? 'Hostname copied and filled'
          : 'Confirmation phrase copied and filled',
      )
      window.setTimeout(() => setCopiedConfirmationTarget(false), 1500)
    } catch {
      toast.success(
        servers.length === 1
          ? 'Hostname filled'
          : 'Confirmation phrase filled',
      )
    }
  }

  const handleClose = () => {
    if (isPending) return
    setConfirmationText('')
    setCopiedConfirmationTarget(false)
    onClose()
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) handleClose()
      }}
    >
      <DialogContent
        className="max-w-2xl border-border bg-card p-0"
        showCloseButton
      >
        <div className="space-y-6 p-6">
          <DialogHeader className="space-y-3 text-left">
            <DialogTitle className="text-3xl font-semibold tracking-tight text-foreground">
              {title}
            </DialogTitle>
            <DialogDescription className="text-base text-muted-foreground">
              {description}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 text-destructive" />
              <div>
                <p className="font-medium text-foreground">
                  This can not be undone.
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Click{' '}
                  <button
                    type="button"
                    onClick={copyConfirmationTarget}
                    disabled={isPending}
                    className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 font-mono text-foreground transition hover:bg-muted/80 focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
                    title={
                      servers.length === 1
                        ? 'Copy and fill hostname'
                        : 'Copy and fill confirmation phrase'
                    }
                  >
                    {confirmationTarget}
                    {copiedConfirmationTarget ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>{' '}
                  to fill confirmation.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium text-foreground">
              Selected servers
            </p>
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-border p-3">
              {servers.map((server) => {
                const isManaged = isManagedCloudProvider(server.provider)
                const isBlocked =
                  isManaged &&
                  (toCount(server.domainCount) > 0 ||
                    toCount(server.inboxCount) > 0)

                return (
                  <div
                    key={server.id}
                    className={cn(
                      'rounded-lg border p-3',
                      isBlocked
                        ? 'border-destructive/30 bg-destructive/5'
                        : 'border-border bg-background',
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <ServerIcon className="h-4 w-4 text-muted-foreground" />
                          <p className="truncate font-medium text-foreground">
                            {server.name}
                          </p>
                        </div>
                        <p className="mt-1 truncate text-sm text-muted-foreground">
                          {server.hostname}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {isManaged
                            ? `${server.provider} managed`
                            : server.provider || 'Inventory only'}
                          {' • '}
                          {toCount(server.domainCount)} domains
                          {' • '}
                          {toCount(server.inboxCount)} inboxes
                        </p>
                      </div>
                      <span
                        className={cn(
                          'shrink-0 rounded-full px-2 py-1 text-xs font-medium',
                          isBlocked
                            ? 'bg-destructive/10 text-destructive'
                            : isManaged
                              ? 'bg-amber-500/10 text-amber-700'
                              : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {isBlocked
                          ? 'Blocked'
                          : isManaged
                            ? 'Deprovision'
                            : 'Delete'}
                      </span>
                    </div>
                    {isBlocked ? (
                      <p className="mt-2 text-xs text-destructive">
                        Remove all domains and inboxes before deprovisioning
                        this managed server.
                      </p>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <input
              value={confirmationText}
              onChange={(event) => setConfirmationText(event.target.value)}
              placeholder={
                servers.length === 1
                  ? 'Enter server hostname'
                  : 'Enter confirmation phrase'
              }
              className="w-full rounded-xl border border-border bg-background px-4 py-3 text-lg text-foreground focus:border-transparent focus:ring-2 focus:ring-primary"
            />
            {hasBlockers ? (
              <p className="text-sm text-destructive">
                One or more selected managed servers still have domains or
                inboxes attached.
              </p>
            ) : null}
          </div>

          <DialogFooter className="flex-row items-center justify-between gap-3 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={isPending}
              className="rounded-xl"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirm}
              disabled={!confirmationMatches || hasBlockers || isPending}
              className="rounded-xl"
            >
              <Trash2 className="h-4 w-4" />
              {isPending
                ? managedServers.length > 0
                  ? 'Processing...'
                  : 'Deleting...'
                : title}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
