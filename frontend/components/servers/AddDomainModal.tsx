'use client'

import { useState } from 'react'
import { X, Globe } from 'lucide-react'
import { useCreateDomain, useServers } from '@/hooks/api/useServers'
import { useClients } from '@/hooks/api/useSettings'
import { SearchSelect } from '@/components/ui/search-select'
import { toast } from 'sonner'

interface AddDomainModalProps {
  isOpen: boolean
  onClose: () => void
  serverId?: string
  clientId?: string
}

export default function AddDomainModal({
  isOpen,
  onClose,
  serverId: initialServerId,
  clientId: initialClientId,
}: AddDomainModalProps) {
  const [domainName, setDomainName] = useState('')
  const [primaryDomain, setPrimaryDomain] = useState('')
  const [selectedServerId, setSelectedServerId] = useState(
    initialServerId || '',
  )
  const [selectedClientId, setSelectedClientId] = useState(
    initialClientId || '',
  )
  const [selectedServerLabel, setSelectedServerLabel] = useState('')
  const [selectedClientLabel, setSelectedClientLabel] = useState('')
  const [serverSearch, setServerSearch] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const createDomain = useCreateDomain()
  const { data: servers, isLoading: serversLoading } = useServers(undefined, {
    search: serverSearch,
    limit: 25,
  })
  const { data: clients, isLoading: clientsLoading } = useClients(
    clientSearch,
    25,
  )

  // Use initialServerId if provided, otherwise use local state
  const effectiveServerId = initialServerId || selectedServerId
  const showServerSelector = !initialServerId

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!domainName.trim()) {
      toast.error('Please enter a domain name')
      return
    }

    if (!effectiveServerId) {
      toast.error('Please select a server')
      return
    }

    const forwardingPrimaryDomain = primaryDomain.trim()

    try {
      await createDomain.mutateAsync({
        serverId: effectiveServerId,
        clientId: selectedClientId || undefined,
        name: domainName.trim().toLowerCase(),
        ...(forwardingPrimaryDomain
          ? { primaryDomain: forwardingPrimaryDomain }
          : {}),
      })
      toast.success('Domain added and DNS/mailserver provisioning started')
      handleClose()
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes('409')) {
        toast.error('Domain already exists')
      } else {
        toast.error('Failed to add domain')
      }
    }
  }

  const handleClose = () => {
    setDomainName('')
    setPrimaryDomain('')
    setSelectedServerId(initialServerId || '')
    setSelectedClientId(initialClientId || '')
    setSelectedServerLabel('')
    setSelectedClientLabel('')
    setServerSearch('')
    setClientSearch('')
    onClose()
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative bg-card border border-border rounded-xl shadow-xl w-full max-w-md mx-4">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Globe className="h-5 w-5 text-primary" />
            </div>
            <h2 className="text-lg font-semibold text-foreground">
              Add Domain
            </h2>
          </div>
          <button
            onClick={handleClose}
            className="p-2 hover:bg-muted rounded-lg transition-colors"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6">
          {showServerSelector && (
            <div className="mb-4">
              <label className="block text-sm font-medium text-foreground mb-2">
                Server
              </label>
              {serversLoading ? (
                <div className="w-full px-3 py-2 bg-background border border-border rounded-lg text-muted-foreground">
                  Loading servers...
                </div>
              ) : !servers || servers.length === 0 ? (
                <div className="text-sm text-muted-foreground p-3 bg-muted/50 rounded-lg">
                  No servers available. Please add a server first.
                </div>
              ) : (
                <SearchSelect
                  value={selectedServerId}
                  selectedLabel={selectedServerLabel}
                  options={servers.map((server) => ({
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
                />
              )}
            </div>
          )}

          <div className="mb-4">
            <label className="block text-sm font-medium text-foreground mb-2">
              Client (Optional)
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
            <p className="mt-2 text-xs text-muted-foreground">
              Leave blank to use the server’s default client assignment.
            </p>
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium text-foreground mb-2">
              Domain Name
            </label>
            <input
              type="text"
              value={domainName}
              onChange={(e) => setDomainName(e.target.value)}
              placeholder="example.com"
              className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
              autoFocus={!showServerSelector}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Enter the domain you want to provision. SMTPInfra will create the
              zone records in the background after the domain is added.
            </p>
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium text-foreground mb-2">
              Primary Domain for Forwarding (Optional)
            </label>
            <input
              type="text"
              value={primaryDomain}
              onChange={(e) => setPrimaryDomain(e.target.value)}
              placeholder="mybusiness.io"
              className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
            />
            <p className="mt-2 text-xs text-muted-foreground">
              This domain will redirect visitors to the primary domain. Leave
              blank to use the client profile.
            </p>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-muted-foreground hover:text-foreground transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                !domainName.trim() ||
                !effectiveServerId ||
                createDomain.isPending
              }
              className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {createDomain.isPending ? 'Adding...' : 'Add Domain'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
