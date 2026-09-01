'use client'

import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import {
  Mail,
  MoreVertical,
  Settings,
  Trash2,
  TestTube,
  RefreshCw,
  Send,
  Inbox,
  Globe,
  Download,
  Loader2,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Clock3,
  ChevronDown,
} from 'lucide-react'
import { DailyLimitBadge } from './DailyLimitBadge'
import { WarmupToggle } from './WarmupToggle'
import { WarmupReputationBadge } from './WarmupReputationBadge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface ConnectionProbeHealth {
  success: boolean
  error?: string
  latencyMs?: number
  state?: 'ok' | 'failed' | 'unknown'
  via?: 'direct' | 'ssh'
  checkedAt?: string
}

export interface MailboxRowData {
  id: string
  email: string
  displayName: string
  serverId: string
  domainId: string
  serverName?: string
  domainName?: string
  clientName?: string
  status: string
  dailySent: number
  dailyLimit: number
  warmupEnabled: boolean
  warmupReputation: number | null
  hasIssue: boolean
  issueSeverity?: 'info' | 'warning' | 'error' | 'critical'
  issueMessage?: string
  smartleadSyncStatus?:
    | 'queued'
    | 'syncing'
    | 'synced'
    | 'failed'
    | 'not_found'
    | 'skipped'
  smartleadLastSyncedAt?: string
  smartleadSyncError?: string
  smartleadCampaignCount?: number | null
  smartleadSmtpSuccess?: boolean | null
  smartleadImapSuccess?: boolean | null
  smtpHealth?: ConnectionProbeHealth | null
  imapHealth?: ConnectionProbeHealth | null
  connectionLastCheckedAt?: string
  recentBounceCount?: number
  recentMailDaemonCount?: number
  lastBounceAt?: string
  lastBounceCode?: string
  lastBounceMessage?: string
  lastMailDaemonAt?: string
  lastMailDaemonFromAddress?: string
  lastMailDaemonSubject?: string
  lastMailDaemonPreview?: string
  deliveryImpaired?: boolean
  deliveryImpairmentReason?: string
  deliveryLastSignalAt?: string
}

interface MailboxesTableProps {
  mailboxes: MailboxRowData[]
  selectedIds: string[]
  onSelectAll: (selected: boolean) => void
  onSelectOne: (id: string, selected: boolean) => void
  onToggleWarmup: (id: string, enabled: boolean) => Promise<void>
  onDelete: (id: string) => void
  onConfigure: (id: string) => void
  onConfigureImap: (id: string) => void
  onTestConnection: (id: string) => void
  onSendEmail: (id: string) => void
  onViewDns: (id: string) => void
}

function formatSyncLabel(mailbox: MailboxRowData) {
  switch (mailbox.smartleadSyncStatus) {
    case 'queued':
      return 'Queued'
    case 'syncing':
      return 'Syncing'
    case 'failed':
      return 'Sync failed'
    case 'not_found':
      return 'Not in Smartlead'
    case 'synced':
      return mailbox.smartleadLastSyncedAt ? 'Smartlead synced' : 'Synced'
    default:
      return null
  }
}

function SmartleadRowSyncBadge({ mailbox }: { mailbox: MailboxRowData }) {
  const label = formatSyncLabel(mailbox)
  if (!label) return null

  const isActive =
    mailbox.smartleadSyncStatus === 'queued' ||
    mailbox.smartleadSyncStatus === 'syncing'
  const isProblem =
    mailbox.smartleadSyncStatus === 'failed' ||
    mailbox.smartleadSyncStatus === 'not_found'

  return (
    <span
      title={mailbox.smartleadSyncError ?? label}
      className={`inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
        isProblem
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : isActive
            ? 'border-primary/30 bg-primary/10 text-primary'
            : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700'
      }`}
    >
      <RefreshCw className={`h-3 w-3 ${isActive ? 'animate-spin' : ''}`} />
      <span className="truncate">{label}</span>
    </span>
  )
}

function DeliveryEvidenceBadges({ mailbox }: { mailbox: MailboxRowData }) {
  const mailDaemonCount = mailbox.recentMailDaemonCount ?? 0
  const bounceCount = mailbox.recentBounceCount ?? 0
  const hasMailDaemonEvidence = mailDaemonCount > 0
  const hasBounceEvidence = bounceCount > 0
  const hasOnlyComputedImpairment =
    Boolean(mailbox.deliveryImpaired) &&
    !hasMailDaemonEvidence &&
    !hasBounceEvidence

  if (
    !hasMailDaemonEvidence &&
    !hasBounceEvidence &&
    !hasOnlyComputedImpairment
  ) {
    return null
  }

  const mailDaemonTitle = [
    mailbox.lastMailDaemonSubject,
    mailbox.lastMailDaemonPreview,
    mailbox.lastMailDaemonFromAddress,
  ]
    .filter(Boolean)
    .join(' | ')

  const bounceTitle = [mailbox.lastBounceCode, mailbox.lastBounceMessage]
    .filter(Boolean)
    .join(' | ')

  return (
    <>
      {hasMailDaemonEvidence && (
        <span
          title={mailDaemonTitle || mailbox.deliveryImpairmentReason}
          className="inline-flex max-w-full items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive"
        >
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="truncate">MAILER-DAEMON {mailDaemonCount}</span>
        </span>
      )}
      {hasBounceEvidence && (
        <span
          title={bounceTitle || mailbox.deliveryImpairmentReason}
          className="inline-flex max-w-full items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-700"
        >
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="truncate">Bounce {bounceCount}</span>
        </span>
      )}
      {hasOnlyComputedImpairment && (
        <span
          title={mailbox.deliveryImpairmentReason}
          className="inline-flex max-w-full items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-700"
        >
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="truncate">Impaired</span>
        </span>
      )}
    </>
  )
}

function formatConnectionCheckedAt(value?: string) {
  if (!value) return 'Not scanned'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Last scan time unknown'

  return `Last checked ${date.toLocaleString()}`
}

function summarizeProbeFailure(label: 'SMTP' | 'IMAP', error?: string) {
  if (!error) return `${label} fail`

  const normalized = error.toLowerCase()
  if (
    /auth|authentication|credential|login|password|username|invalid user/.test(
      normalized,
    )
  ) {
    return `${label} auth`
  }
  if (/timeout|timed out|etimedout|greeting never received/.test(normalized)) {
    return `${label} timeout`
  }
  if (/econnrefused|refused/.test(normalized)) {
    return `${label} refused`
  }
  if (/ehostunreach|enetunreach|unreachable/.test(normalized)) {
    return `${label} unreachable`
  }
  if (/missing|not configured/.test(normalized)) {
    return `${label} missing`
  }

  return `${label} fail`
}

function ConnectionHealthBadge({
  label,
  probe,
  checkedAt,
}: {
  label: 'SMTP' | 'IMAP'
  probe?: ConnectionProbeHealth | null
  checkedAt?: string
}) {
  if (!probe) {
    return (
      <span
        title={`${label} has not been scanned yet`}
        className="inline-flex w-fit items-center gap-1 rounded border border-border bg-muted/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
      >
        <Clock3 className="h-3 w-3" />
        {label} new
      </span>
    )
  }

  const titleParts = [formatConnectionCheckedAt(checkedAt)]
  if (probe.latencyMs != null) titleParts.push(`${probe.latencyMs}ms`)
  if (!probe.success && probe.error) titleParts.push(probe.error)

  return (
    <span
      title={titleParts.join(' · ')}
      className={`inline-flex w-fit max-w-32 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
        probe.success
          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700'
          : 'border-destructive/30 bg-destructive/10 text-destructive'
      }`}
    >
      {probe.success ? (
        <CheckCircle2 className="h-3 w-3" />
      ) : (
        <AlertTriangle className="h-3 w-3" />
      )}
      <span className="truncate">
        {probe.success
          ? `${label} OK`
          : summarizeProbeFailure(label, probe.error)}
      </span>
    </span>
  )
}

function getMailboxConnectionStatus(mailbox: MailboxRowData) {
  const smtp = mailbox.smtpHealth
  const imap = mailbox.imapHealth

  if (!smtp || !imap) {
    return {
      label: mailbox.hasIssue ? 'Review' : 'Not scanned',
      title:
        mailbox.issueMessage ??
        'Run Scan SMTP/IMAP to verify this inbox before export or sending.',
      className: mailbox.hasIssue
        ? 'border-amber-500/25 bg-amber-500/10 text-amber-700'
        : 'border-border bg-muted/60 text-muted-foreground',
      icon: mailbox.hasIssue ? AlertTriangle : Clock3,
    }
  }

  if (smtp.success && imap.success) {
    return {
      label: mailbox.hasIssue ? 'Healthy + review' : 'Healthy',
      title:
        mailbox.issueMessage ??
        `${formatConnectionCheckedAt(mailbox.connectionLastCheckedAt)} - SMTP and IMAP passed.`,
      className: mailbox.hasIssue
        ? 'border-amber-500/25 bg-amber-500/10 text-amber-700'
        : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700',
      icon: mailbox.hasIssue ? AlertTriangle : CheckCircle2,
    }
  }

  const failedProtocols = [
    !smtp.success ? summarizeProbeFailure('SMTP', smtp.error) : null,
    !imap.success ? summarizeProbeFailure('IMAP', imap.error) : null,
  ].filter(Boolean)
  const errorParts = [
    !smtp.success && smtp.error ? `SMTP: ${smtp.error}` : null,
    !imap.success && imap.error ? `IMAP: ${imap.error}` : null,
  ].filter(Boolean)

  return {
    label: failedProtocols.join(' + '),
    title:
      errorParts.join(' | ') || mailbox.issueMessage || 'Connection failed',
    className: 'border-destructive/30 bg-destructive/10 text-destructive',
    icon: AlertTriangle,
  }
}

function ConnectionStatusIndicator({ mailbox }: { mailbox: MailboxRowData }) {
  const status = getMailboxConnectionStatus(mailbox)
  const Icon = status.icon

  return (
    <span
      title={status.title}
      className={`inline-flex max-w-56 items-center gap-1 rounded border px-2 py-1 text-xs font-medium ${status.className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{status.label}</span>
    </span>
  )
}

function MailboxRow({
  mailbox,
  isSelected,
  onSelect,
  onToggleWarmup,
  onDelete,
  onConfigure,
  onConfigureImap,
  onTestConnection,
  onSendEmail,
  onViewDns,
}: {
  mailbox: MailboxRowData
  isSelected: boolean
  onSelect: (selected: boolean) => void
  onToggleWarmup: (enabled: boolean) => Promise<void>
  onDelete: () => void
  onConfigure: () => void
  onConfigureImap: () => void
  onTestConnection: () => void
  onSendEmail: () => void
  onViewDns: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0 })
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (menuOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect()
      setMenuPos({
        top: rect.bottom + 4,
        right: window.innerWidth - rect.right,
      })
    }
  }, [menuOpen])

  const menu = menuOpen
    ? createPortal(
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setMenuOpen(false)}
          />
          <div
            className="fixed z-50 w-44 rounded-lg border bg-card shadow-lg"
            style={{ top: menuPos.top, right: menuPos.right }}
          >
            <button
              onClick={() => {
                onViewDns()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted/50"
            >
              <Globe className="h-4 w-4" />
              View DNS
            </button>
            <button
              onClick={() => {
                onTestConnection()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted/50"
            >
              <TestTube className="h-4 w-4" />
              Test Connection
            </button>
            <button
              onClick={() => {
                onSendEmail()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted/50"
            >
              <Send className="h-4 w-4" />
              Send Email
            </button>
            <button
              onClick={() => {
                onConfigure()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted/50"
            >
              <Settings className="h-4 w-4" />
              Configure Warmup
            </button>
            <button
              onClick={() => {
                onConfigureImap()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted/50"
            >
              <Inbox className="h-4 w-4" />
              Configure IMAP
            </button>
            <button
              onClick={() => {
                onDelete()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
          </div>
        </>,
        document.body,
      )
    : null

  return (
    <tr className="border-b border-border hover:bg-muted/50 transition-colors">
      {/* Checkbox */}
      <td className="py-3 px-4">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={(e) => onSelect(e.target.checked)}
          className="h-4 w-4 rounded border-border text-primary focus:ring-ring"
        />
      </td>

      {/* Email & Name */}
      <td className="py-3 px-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
            <Mail className="h-4 w-4 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium text-foreground">{mailbox.email}</p>
            <p className="text-xs text-muted-foreground">
              {mailbox.displayName}
              {mailbox.clientName ? ` · ${mailbox.clientName}` : ''}
            </p>
            {(mailbox.smartleadSyncStatus ||
              mailbox.smartleadCampaignCount != null ||
              mailbox.deliveryImpaired ||
              (mailbox.recentMailDaemonCount ?? 0) > 0 ||
              (mailbox.recentBounceCount ?? 0) > 0) && (
              <div className="mt-1 flex max-w-64 flex-wrap items-center gap-1.5">
                <SmartleadRowSyncBadge mailbox={mailbox} />
                {mailbox.smartleadCampaignCount != null && (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    {mailbox.smartleadCampaignCount} campaign
                    {mailbox.smartleadCampaignCount === 1 ? '' : 's'}
                  </span>
                )}
                <DeliveryEvidenceBadges mailbox={mailbox} />
              </div>
            )}
          </div>
        </div>
      </td>

      {/* Server */}
      <td className="py-3 px-4">
        <div className="space-y-0.5">
          <Link
            href={`/dashboard/servers/${mailbox.serverId}`}
            className="text-sm text-muted-foreground hover:text-foreground hover:underline"
          >
            {mailbox.serverName || 'Unknown'}
          </Link>
          <p className="text-xs text-muted-foreground">
            {mailbox.domainName || 'No domain'}
          </p>
        </div>
      </td>

      {/* Daily Limit */}
      <td className="py-3 px-4">
        <DailyLimitBadge
          sent={mailbox.dailySent}
          limit={mailbox.dailyLimit}
          variant="compact"
        />
      </td>

      {/* Warmup Enabled */}
      <td className="py-3 px-4">
        <WarmupToggle
          enabled={mailbox.warmupEnabled}
          onToggle={onToggleWarmup}
        />
      </td>

      {/* Warmup Reputation */}
      <td className="py-3 px-4">
        {mailbox.warmupEnabled && mailbox.warmupReputation != null ? (
          <WarmupReputationBadge
            percentage={mailbox.warmupReputation}
            showLabel={false}
          />
        ) : mailbox.warmupEnabled ? (
          <span className="text-xs text-muted-foreground">Not warmed</span>
        ) : (
          <span className="text-xs text-muted-foreground">N/A</span>
        )}
      </td>

      {/* SMTP / IMAP Health */}
      <td className="py-3 px-4">
        <div className="flex flex-col gap-1">
          <ConnectionHealthBadge
            label="SMTP"
            probe={mailbox.smtpHealth}
            checkedAt={mailbox.connectionLastCheckedAt}
          />
          <ConnectionHealthBadge
            label="IMAP"
            probe={mailbox.imapHealth}
            checkedAt={mailbox.connectionLastCheckedAt}
          />
        </div>
      </td>

      {/* Status */}
      <td className="py-3 px-4">
        <ConnectionStatusIndicator mailbox={mailbox} />
      </td>

      {/* Actions */}
      <td className="py-3 px-4">
        <div className="relative">
          <button
            ref={buttonRef}
            onClick={() => setMenuOpen(!menuOpen)}
            className="rounded p-1 hover:bg-muted"
          >
            <MoreVertical className="h-4 w-4 text-muted-foreground" />
          </button>
          {menu}
        </div>
      </td>
    </tr>
  )
}

export function MailboxesTable({
  mailboxes,
  selectedIds,
  onSelectAll,
  onSelectOne,
  onToggleWarmup,
  onDelete,
  onConfigure,
  onConfigureImap,
  onTestConnection,
  onSendEmail,
  onViewDns,
}: MailboxesTableProps) {
  const allSelected =
    mailboxes.length > 0 && selectedIds.length === mailboxes.length
  const someSelected =
    selectedIds.length > 0 && selectedIds.length < mailboxes.length

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[1080px]">
        <thead>
          <tr className="border-b bg-muted/50">
            <th className="py-3 px-4 text-left">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected
                }}
                onChange={(e) => onSelectAll(e.target.checked)}
                className="h-4 w-4 rounded border-border text-primary focus:ring-ring"
              />
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Email Account
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Server
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Daily Limit
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Warmup
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Reputation
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              SMTP / IMAP
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Status
            </th>
            <th className="py-3 px-4 w-10"></th>
          </tr>
        </thead>
        <tbody>
          {mailboxes.map((mailbox) => (
            <MailboxRow
              key={mailbox.id}
              mailbox={mailbox}
              isSelected={selectedIds.includes(mailbox.id)}
              onSelect={(selected) => onSelectOne(mailbox.id, selected)}
              onToggleWarmup={(enabled) => onToggleWarmup(mailbox.id, enabled)}
              onDelete={() => onDelete(mailbox.id)}
              onConfigure={() => onConfigure(mailbox.id)}
              onConfigureImap={() => onConfigureImap(mailbox.id)}
              onTestConnection={() => onTestConnection(mailbox.id)}
              onSendEmail={() => onSendEmail(mailbox.id)}
              onViewDns={() => onViewDns(mailbox.id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

interface BulkActionsBarProps {
  selectedCount: number
  onEnableWarmup: () => void
  onDisableWarmup: () => void
  onPause: () => void
  onResume: () => void
  onScanConnection: () => void
  isScanningConnection?: boolean
  onRepairConnection: () => void
  isRepairingConnection?: boolean
  onExportSmartleadCsv: () => void
  isExportingSmartleadCsv?: boolean
  onRegisterSmartlead: () => void
  onDelete: () => void
  onClear: () => void
}

export function BulkActionsBar({
  selectedCount,
  onEnableWarmup,
  onDisableWarmup,
  onPause,
  onResume,
  onScanConnection,
  isScanningConnection = false,
  onRepairConnection,
  isRepairingConnection = false,
  onExportSmartleadCsv,
  isExportingSmartleadCsv = false,
  onRegisterSmartlead,
  onDelete,
  onClear,
}: BulkActionsBarProps) {
  if (selectedCount <= 0) return null
  const isConnectionBusy = isScanningConnection || isRepairingConnection
  const primaryHealthLabel = isScanningConnection
    ? 'Scanning SMTP/IMAP...'
    : isRepairingConnection
      ? 'Repairing SMTP/IMAP...'
      : 'Scan SMTP/IMAP'
  const actionsDisabled = isConnectionBusy || isExportingSmartleadCsv

  return (
    <div className="flex items-center justify-between rounded-lg border bg-muted/50 px-4 py-3">
      <span className="text-sm font-medium text-foreground">
        {selectedCount} mailbox{selectedCount !== 1 ? 'es' : ''} selected
      </span>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onScanConnection}
          disabled={actionsDisabled}
        >
          {isConnectionBusy ? (
            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
          ) : (
            <TestTube className="mr-1 h-3 w-3" />
          )}
          {primaryHealthLabel}
        </Button>

        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={actionsDisabled}>
              <MoreVertical className="mr-1 h-3 w-3" />
              More actions
              <ChevronDown className="ml-1 h-3 w-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem
              onClick={onRepairConnection}
              disabled={actionsDisabled}
            >
              <ShieldCheck className="mr-2 h-3.5 w-3.5" />
              Repair SMTP/IMAP
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onExportSmartleadCsv}
              disabled={actionsDisabled}
            >
              {isExportingSmartleadCsv ? (
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="mr-2 h-3.5 w-3.5" />
              )}
              Export CSV
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={onRegisterSmartlead}
              disabled={actionsDisabled}
            >
              <img
                src="/smartlead-icon.svg"
                alt=""
                aria-hidden="true"
                className="mr-2 h-4 w-4 rounded"
              />
              Push to Smartlead
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onEnableWarmup}
              disabled={actionsDisabled}
            >
              <RefreshCw className="mr-2 h-3.5 w-3.5" />
              Enable warmup
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={onDisableWarmup}
              disabled={actionsDisabled}
            >
              Disable warmup
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onPause} disabled={actionsDisabled}>
              Pause sending
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onResume} disabled={actionsDisabled}>
              Resume sending
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onDelete}
              disabled={actionsDisabled}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="mr-2 h-3.5 w-3.5" />
              Delete selected
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>
    </div>
  )
}
