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
} from 'lucide-react'
import { DailyLimitBadge } from './DailyLimitBadge'
import { WarmupToggle } from './WarmupToggle'
import { WarmupReputationBadge } from './WarmupReputationBadge'
import { MailboxIssueIndicator } from './MailboxIssueBadge'
import { Button } from '@/components/ui/button'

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
            className="fixed z-50 w-44 rounded-lg border bg-white shadow-lg"
            style={{ top: menuPos.top, right: menuPos.right }}
          >
            <button
              onClick={() => {
                onViewDns()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              <Globe className="h-4 w-4" />
              View DNS
            </button>
            <button
              onClick={() => {
                onTestConnection()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              <TestTube className="h-4 w-4" />
              Test Connection
            </button>
            <button
              onClick={() => {
                onSendEmail()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              <Send className="h-4 w-4" />
              Send Email
            </button>
            <button
              onClick={() => {
                onConfigure()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              <Settings className="h-4 w-4" />
              Configure Warmup
            </button>
            <button
              onClick={() => {
                onConfigureImap()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
            >
              <Inbox className="h-4 w-4" />
              Configure IMAP
            </button>
            <button
              onClick={() => {
                onDelete()
                setMenuOpen(false)
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50"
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
    <tr className="border-b border-gray-100 hover:bg-gray-50/50 transition-colors">
      {/* Checkbox */}
      <td className="py-3 px-4">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={(e) => onSelect(e.target.checked)}
          className="h-4 w-4 rounded border-gray-300 text-neutral-900 focus:ring-neutral-500"
        />
      </td>

      {/* Email & Name */}
      <td className="py-3 px-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-neutral-100">
            <Mail className="h-4 w-4 text-neutral-600" />
          </div>
          <div>
            <p className="font-medium text-gray-900">{mailbox.email}</p>
            <p className="text-xs text-gray-500">
              {mailbox.displayName}
              {mailbox.clientName ? ` · ${mailbox.clientName}` : ''}
            </p>
          </div>
        </div>
      </td>

      {/* Server */}
      <td className="py-3 px-4">
        <div className="space-y-0.5">
          <Link
            href={`/dashboard/servers/${mailbox.serverId}`}
            className="text-sm text-gray-600 hover:text-neutral-900 hover:underline"
          >
            {mailbox.serverName || 'Unknown'}
          </Link>
          <p className="text-xs text-gray-400">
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
          <span className="text-xs text-gray-400">Not warmed</span>
        ) : (
          <span className="text-xs text-gray-400">N/A</span>
        )}
      </td>

      {/* Issue */}
      <td className="py-3 px-4">
        <MailboxIssueIndicator
          hasIssue={mailbox.hasIssue}
          severity={mailbox.issueSeverity}
          tooltip={mailbox.issueMessage}
        />
      </td>

      {/* Actions */}
      <td className="py-3 px-4">
        <div className="relative">
          <button
            ref={buttonRef}
            onClick={() => setMenuOpen(!menuOpen)}
            className="rounded p-1 hover:bg-gray-100"
          >
            <MoreVertical className="h-4 w-4 text-gray-500" />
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
    <div className="overflow-hidden rounded-lg border bg-white">
      <table className="w-full">
        <thead>
          <tr className="border-b bg-gray-50">
            <th className="py-3 px-4 text-left">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected
                }}
                onChange={(e) => onSelectAll(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-neutral-900 focus:ring-neutral-500"
              />
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
              Email Account
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
              Server
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
              Daily Limit
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
              Warmup
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
              Reputation
            </th>
            <th className="py-3 px-4 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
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
  onRegisterSmartlead: () => void
  onDelete: () => void
  onClear: () => void
}

export function BulkActionsBar({
  selectedCount,
  onEnableWarmup,
  onDisableWarmup,
  onRegisterSmartlead,
  onDelete,
  onClear,
}: BulkActionsBarProps) {
  if (selectedCount === 0) return null

  return (
    <div className="flex items-center justify-between rounded-lg border bg-neutral-50 px-4 py-3">
      <span className="text-sm font-medium text-gray-700">
        {selectedCount} mailbox{selectedCount !== 1 ? 'es' : ''} selected
      </span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={onEnableWarmup}>
          <RefreshCw className="mr-1 h-3 w-3" />
          Enable Warmup
        </Button>
        <Button variant="outline" size="sm" onClick={onDisableWarmup}>
          Disable Warmup
        </Button>
        <Button variant="outline" size="sm" onClick={onRegisterSmartlead}>
          Register Smartlead
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onDelete}
          className="text-red-600 hover:text-red-700"
        >
          <Trash2 className="mr-1 h-3 w-3" />
          Delete
        </Button>
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>
    </div>
  )
}
