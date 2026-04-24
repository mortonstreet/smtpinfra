'use client'

import { useMemo, useState } from 'react'
import { Upload, FileSpreadsheet } from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import {
  useBulkImportDomains,
  useServers,
  type BulkDomainImportSummary,
} from '@/hooks/api/useServers'
import { useClients } from '@/hooks/api/useSettings'
import { SearchSelect } from '@/components/ui/search-select'
import { toast } from 'sonner'

interface BulkImportDomainsModalProps {
  isOpen: boolean
  onClose: () => void
  serverId?: string
  clientId?: string
}

export default function BulkImportDomainsModal({
  isOpen,
  onClose,
  serverId,
  clientId,
}: BulkImportDomainsModalProps) {
  const [selectedServerId, setSelectedServerId] = useState(serverId ?? '')
  const [selectedClientId, setSelectedClientId] = useState(clientId ?? '')
  const [selectedServerLabel, setSelectedServerLabel] = useState('')
  const [selectedClientLabel, setSelectedClientLabel] = useState('')
  const [serverSearch, setServerSearch] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [primaryDomain, setPrimaryDomain] = useState('')
  const [csvContent, setCsvContent] = useState('')
  const [skipExisting, setSkipExisting] = useState(true)
  const [result, setResult] = useState<BulkDomainImportSummary | null>(null)

  const { data: servers, isLoading: serversLoading } = useServers(undefined, {
    search: serverSearch,
    limit: 25,
  })
  const { data: clients, isLoading: clientsLoading } = useClients(
    clientSearch,
    25,
  )
  const importDomains = useBulkImportDomains()

  const canSubmit = useMemo(() => {
    return Boolean(csvContent.trim() && (serverId || selectedServerId))
  }, [csvContent, selectedServerId, serverId])

  const handleClose = () => {
    setCsvContent('')
    setSkipExisting(true)
    setResult(null)
    setSelectedServerId(serverId ?? '')
    setSelectedClientId(clientId ?? '')
    setSelectedServerLabel('')
    setSelectedClientLabel('')
    setServerSearch('')
    setClientSearch('')
    setPrimaryDomain('')
    onClose()
  }

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    if (!file) return

    if (!file.name.endsWith('.csv')) {
      toast.error('Please upload a CSV file')
      return
    }

    const content = await file.text()
    setCsvContent(content)
    setResult(null)
  }

  const handleImport = async () => {
    try {
      const response = await importDomains.mutateAsync({
        csvContent,
        serverId: (serverId ?? selectedServerId) || undefined,
        clientId: selectedClientId || undefined,
        ...(primaryDomain.trim()
          ? { primaryDomain: primaryDomain.trim() }
          : {}),
        skipExisting,
        waitForProvisioning: false,
        autoCreateInboxes: false,
      })

      setResult(response)
      const processedCount = response.created + response.createdWithErrors
      if (response.createdWithErrors > 0) {
        toast.success(
          `Processed ${processedCount} domain${processedCount === 1 ? '' : 's'}: ${response.created} queued, ${response.createdWithErrors} need attention.`,
        )
      } else {
        toast.success(
          `Queued ${response.created} domain${response.created === 1 ? '' : 's'} for provisioning`,
        )
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Import failed'
      toast.error(
        message === 'Failed to fetch'
          ? 'The import request did not return a response. Try a smaller batch or retry now that provisioning runs in the background.'
          : message,
      )
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Bulk Import Domains"
      subtitle="Paste one domain per line. CSV headers still work when a row needs a server or client override."
      className="max-w-xl"
    >
      <div className="max-h-[calc(100vh-12rem)] space-y-4 overflow-y-auto pr-1">
        {!serverId && (
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">
              Default server
            </label>
            <SearchSelect
              value={selectedServerId}
              selectedLabel={selectedServerLabel}
              options={(servers ?? []).map((server) => ({
                value: server.id,
                label: server.name,
                description: server.hostname,
              }))}
              onValueChange={(value, option) => {
                setSelectedServerId(value ?? '')
                setSelectedServerLabel(option?.label ?? '')
              }}
              searchValue={serverSearch}
              onSearchChange={setServerSearch}
              placeholder="Select a server..."
              searchPlaceholder="Search servers..."
              emptyMessage="No servers found"
              loading={serversLoading}
            />
            <p className="text-xs text-muted-foreground">
              Required for simple lists. CSV rows can still override this with a{' '}
              <code className="rounded bg-muted px-1 py-0.5">server</code> or{' '}
              <code className="rounded bg-muted px-1 py-0.5">serverId</code>{' '}
              column.
            </p>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">
            Client profile
          </label>
          <SearchSelect
            value={selectedClientId}
            selectedLabel={selectedClientLabel}
            options={(clients ?? []).map((client) => ({
              value: client.id,
              label: client.name,
              description: client.slug,
            }))}
            onValueChange={(value, option) => {
              setSelectedClientId(value ?? '')
              setSelectedClientLabel(option?.label ?? '')
            }}
            searchValue={clientSearch}
            onSearchChange={setClientSearch}
            placeholder="Inherit from server"
            searchPlaceholder="Search clients..."
            emptyMessage="No clients found"
            allLabel="Inherit from server"
            loading={clientsLoading}
          />
          <p className="text-xs text-muted-foreground">
            Applies to every imported domain unless a CSV row has a client
            column.
          </p>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">
            Primary domain for forwarding
          </label>
          <input
            value={primaryDomain}
            onChange={(event) => setPrimaryDomain(event.target.value)}
            placeholder="mortonstreet.ai"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Applies to every imported domain unless a CSV row sets{' '}
            <code className="rounded bg-muted px-1 py-0.5">primaryDomain</code>,{' '}
            <code className="rounded bg-muted px-1 py-0.5">mainDomain</code> or{' '}
            <code className="rounded bg-muted px-1 py-0.5">forwardTo</code>.
            Leave blank to use the client profile.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium text-foreground">
              Domains
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted/50">
              <Upload className="h-4 w-4" />
              Upload file
              <input
                type="file"
                accept=".csv"
                className="hidden"
                onChange={handleFileChange}
              />
            </label>
          </div>

          <textarea
            value={csvContent}
            onChange={(event) => {
              setCsvContent(event.target.value)
              setResult(null)
            }}
            rows={7}
            placeholder={
              'mortonstreet.ai\nusemortonstreet.com\nmortonstreetpartners.net'
            }
            className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm"
          />

          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <p>
              One domain per line. DNS provisioning is queued in the
              background for each domain.
            </p>
            <p className="mt-1">
              Start with one domain if you want a quick smoke test before
              queueing the full batch.
            </p>
          </div>
        </div>

        <details className="rounded-lg border border-border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-foreground">
            Advanced options
          </summary>
          <div className="mt-3 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
                <input
                  type="checkbox"
                  checked={skipExisting}
                  onChange={(event) => setSkipExisting(event.target.checked)}
                  className="mt-0.5 rounded border-border"
                />
                <span>
                  <span className="font-medium text-foreground">
                    Skip existing
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Existing domains are reported as skipped.
                  </span>
                </span>
              </label>
            </div>

            <p className="text-xs text-muted-foreground">
              The request returns quickly while DNS provisioning continues in
              the background.
            </p>

            <p className="text-xs text-muted-foreground">
              CSV headers also work:{' '}
              <code className="rounded bg-muted px-1 py-0.5">domain</code>,{' '}
              <code className="rounded bg-muted px-1 py-0.5">server</code>,{' '}
              <code className="rounded bg-muted px-1 py-0.5">client</code>,{' '}
              <code className="rounded bg-muted px-1 py-0.5">
                primaryDomain
              </code>
              .
            </p>
          </div>
        </details>

        {result && (
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Domains Queued
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.created}
                </p>
              </div>
              <div className="rounded-lg bg-amber-50 p-3">
                <p className="text-xs uppercase text-amber-700">
                  Created With Issues
                </p>
                <p className="text-2xl font-semibold text-amber-900">
                  {result.createdWithErrors}
                </p>
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Domains skipped
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.skipped}
                </p>
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">
                  Rows failed
                </p>
                <p className="text-2xl font-semibold text-foreground">
                  {result.failed}
                </p>
              </div>
            </div>

            {result.createdWithErrors > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Some domain rows were created before provisioning failed. Fix
                the blocking issue, then rerun the same import to reprovision
                those existing domains.
              </div>
            )}

            <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
              {result.results.map((row) => (
                <div
                  key={`${row.rowNumber}-${row.domain ?? row.status}`}
                  className="flex items-start justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      Row {row.rowNumber}
                      {row.domain ? ` · ${row.domain}` : ''}
                    </p>
                    <p className="text-muted-foreground">{row.detail}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      row.status === 'created'
                        ? 'bg-green-100 text-green-700'
                        : row.status === 'skipped'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={!canSubmit || importDomains.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {importDomains.isPending ? 'Provisioning...' : 'Provision domains'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
