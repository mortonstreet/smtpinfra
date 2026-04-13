'use client'

import { useState } from 'react'
import { X, Server } from 'lucide-react'
import {
  useCreateServer,
  useTestServerConnection,
  useTestServerProvisioning,
} from '@/hooks/api/useServers'
import { useClients } from '@/hooks/api/useSettings'
import {
  connectionResultStatus,
  summarizeConnectionFailure,
  summarizeProvisioningFailure,
} from '@/lib/server-diagnostics'
import { toast } from 'sonner'

interface AddServerModalProps {
  isOpen: boolean
  onClose: () => void
  clientId?: string
}

const SMTPINFRA_SERVER_NAMESERVERS: Record<string, string[]> = {
  smtp1: ['ns1.smtpinfra.com', 'ns2.smtpinfra.com'],
  smtp2: ['ns3.smtpinfra.com', 'ns4.smtpinfra.com'],
}

function getDefaultNameservers(hostname: string, ipAddress: string) {
  const serverLabel = hostname.trim().toLowerCase().split('.')[0]
  const nameservers =
    SMTPINFRA_SERVER_NAMESERVERS[serverLabel] ??
    SMTPINFRA_SERVER_NAMESERVERS.smtp1

  return nameservers.map((host) => ({ host, ip: ipAddress }))
}

export default function AddServerModal({
  isOpen,
  onClose,
  clientId,
}: AddServerModalProps) {
  const [formData, setFormData] = useState({
    clientId: clientId ?? '',
    name: '',
    hostname: '',
    ipAddress: '',
    provider: '',
  })

  const createServer = useCreateServer()
  const testConnection = useTestServerConnection()
  const testProvisioning = useTestServerProvisioning()
  const { data: clients } = useClients()

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleSubmit = async () => {
    try {
      const result = await createServer.mutateAsync({
        clientId: formData.clientId || undefined,
        name: formData.name,
        hostname: formData.hostname,
        ipAddress: formData.ipAddress,
        provider: formData.provider || undefined,
        smtpConfig: {
          host: formData.hostname,
          port: 587,
          secure: false,
          tls: true,
        },
        sshConfig: {
          port: 22,
          nameservers: getDefaultNameservers(
            formData.hostname,
            formData.ipAddress,
          ),
        },
      })
      const serverName = formData.name
      const serverId = result.id
      handleClose()
      const toastId = toast.loading(`Testing ${serverName}...`)
      const connResult = await testConnection
        .mutateAsync(serverId)
        .then((value) => ({ status: 'fulfilled' as const, value }))
        .catch((reason) => ({ status: 'rejected' as const, reason }))
      const provResult = await testProvisioning
        .mutateAsync(serverId)
        .then((value) => ({ status: 'fulfilled' as const, value }))
        .catch((reason) => ({ status: 'rejected' as const, reason }))

      const connected =
        connResult.status === 'fulfilled' && connResult.value.connected
      const smtpWarning =
        connResult.status === 'fulfilled' &&
        connectionResultStatus(connResult.value) === 'warning'
      const provisioned =
        provResult.status === 'fulfilled' && provResult.value.success
      const connectionError =
        connResult.status === 'fulfilled' && !connResult.value.connected
          ? summarizeConnectionFailure(connResult.value)
          : connResult.status === 'rejected'
            ? connResult.reason instanceof Error
              ? connResult.reason.message
              : 'SMTP test failed'
            : undefined
      const provisioningError =
        provResult.status === 'fulfilled' && !provResult.value.success
          ? summarizeProvisioningFailure(provResult.value)
          : provResult.status === 'rejected'
            ? provResult.reason instanceof Error
              ? provResult.reason.message
              : 'Provisioning test failed'
            : undefined

      if (connected && provisioned) {
        toast.success(`${serverName} connected and provisioning ready`, {
          id: toastId,
        })
      } else if (provisioned && smtpWarning) {
        toast.warning(
          `${serverName} provisioning ready; SMTP needs network access before sending: ${connectionError}`,
          { id: toastId },
        )
      } else if (provisioned) {
        toast.warning(
          `${serverName} provisioning ready, but SMTP test failed: ${connectionError || 'check firewall and submission port'}`,
          { id: toastId },
        )
      } else if (connected) {
        toast.warning(
          `${serverName} SMTP connected but provisioning failed: ${provisioningError || 'verify SSH key and provisioning scripts'}`,
          { id: toastId },
        )
      } else {
        const details = [connectionError, provisioningError]
          .filter(Boolean)
          .join(' | ')
        toast.error(
          `${serverName} added but checks failed: ${details || 'check hostname, SMTP listener, SSH, and firewall'}`,
          { id: toastId },
        )
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to add server',
      )
    }
  }

  const handleClose = () => {
    setFormData({
      clientId: clientId ?? '',
      name: '',
      hostname: '',
      ipAddress: '',
      provider: '',
    })
    onClose()
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative bg-card border border-border rounded-xl shadow-xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-card border-b border-border px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Server className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                Add Server
              </h2>
              <p className="text-sm text-muted-foreground">
                Register a mail server for inbox provisioning
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-2 hover:bg-muted rounded-lg transition-colors"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>

        <div className="p-6">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                Client (Optional)
              </label>
              <select
                name="clientId"
                value={formData.clientId}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
              >
                <option value="">No client</option>
                {clients?.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                Server Name
              </label>
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                placeholder="e.g., Primary Mail Server"
                className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                Hostname
              </label>
              <input
                type="text"
                name="hostname"
                value={formData.hostname}
                onChange={handleChange}
                placeholder="e.g., mail.example.com"
                className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                IP Address
              </label>
              <input
                type="text"
                name="ipAddress"
                value={formData.ipAddress}
                onChange={handleChange}
                placeholder="e.g., 192.168.1.100"
                className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                Provider (Optional)
              </label>
              <select
                name="provider"
                value={formData.provider}
                onChange={handleChange}
                className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
              >
                <option value="">Select provider...</option>
                <option value="racknerd">RackNerd</option>
                <option value="aws">AWS</option>
                <option value="gcp">Google Cloud</option>
                <option value="azure">Azure</option>
                <option value="digitalocean">DigitalOcean</option>
                <option value="hetzner">Hetzner</option>
                <option value="linode">Linode</option>
                <option value="vultr">Vultr</option>
                <option value="ovh">OVH</option>
                <option value="contabo">Contabo</option>
                <option value="hostinger">Hostinger</option>
                <option value="other">Other</option>
              </select>
            </div>

            <p className="text-xs text-muted-foreground pt-2">
              SMTP (port 587/STARTTLS), IMAP, and SSH provisioning are
              configured automatically using the hostname.
            </p>
          </div>
        </div>

        <div className="sticky bottom-0 bg-card border-t border-border px-6 py-4 flex justify-between">
          <button
            onClick={handleClose}
            className="px-4 py-2 text-muted-foreground hover:text-foreground transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={
              !formData.name ||
              !formData.hostname ||
              !formData.ipAddress ||
              createServer.isPending
            }
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {createServer.isPending ? 'Adding...' : 'Add Server'}
          </button>
        </div>
      </div>
    </div>
  )
}
