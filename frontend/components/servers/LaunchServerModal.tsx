'use client'

import { useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  Check,
  Globe2,
  LockKeyhole,
  Server,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useClients } from '@/hooks/api/useSettings'
import {
  useInfrastructureProviders,
  useProvisionMailServer,
} from '@/hooks/api/useInfrastructure'
import { cn } from '@/lib/utils'
import {
  buildDedicatedMailServerNameserverHosts,
  CONTABO_CONTRACT_PERIODS,
  CONTABO_PRICING_NOTE,
  getDefaultServerLaunchBuild,
  SERVER_LAUNCH_PROVIDER_DETAILS,
  type ContaboContractPeriod,
  type ServerLaunchBuild,
  type ServerLaunchProviderId,
} from '@shared/types'
import LaunchHetznerModal from './LaunchHetznerModal'
import ServerProviderLogo from './ServerProviderLogo'

type LaunchServerModalProps = {
  isOpen: boolean
  onClose: () => void
  providerId: ServerLaunchProviderId
  clientId?: string
}

type PendingLaunchProviderId = Exclude<ServerLaunchProviderId, 'hetzner'>

const PLATFORM_ZONE = 'smtpinfra.com'

const slugifyLabel = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

function Field({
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
      {description ? (
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      ) : null}
    </div>
  )
}

function SummaryRow({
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

function StatusPill({
  state,
  label,
}: {
  state: 'ready' | 'missing' | 'loading' | 'error' | 'pending'
  label: string
}) {
  const copy =
    state === 'ready'
      ? 'Ready'
      : state === 'loading'
        ? 'Loading'
        : state === 'error'
          ? 'Unavailable'
          : state === 'pending'
            ? 'Gated'
            : 'Missing'

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-1 text-xs font-medium',
        state === 'ready' && 'bg-green-100 text-green-700',
        state === 'missing' && 'bg-amber-100 text-amber-800',
        state === 'loading' && 'bg-slate-100 text-slate-700',
        state === 'error' && 'bg-red-100 text-red-700',
        state === 'pending' && 'bg-blue-100 text-blue-800',
      )}
    >
      {copy}: {label}
    </span>
  )
}

function BuildOption({
  build,
  selected,
  brandColor,
  onSelect,
}: {
  build: ServerLaunchBuild
  selected: boolean
  brandColor: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'rounded-lg border bg-card p-4 text-left transition-colors hover:border-foreground/30',
        selected && 'bg-primary/5',
      )}
      style={selected ? { borderColor: brandColor } : undefined}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-foreground">{build.name}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {build.description}
          </p>
        </div>
        {selected ? (
          <Check className="h-4 w-4 shrink-0" style={{ color: brandColor }} />
        ) : null}
      </div>

      <div className="mt-4 grid grid-cols-4 gap-2 text-sm">
        <div>
          <p className="font-semibold text-foreground">{build.vcpu}</p>
          <p className="text-xs text-muted-foreground">vCPU</p>
        </div>
        <div>
          <p className="font-semibold text-foreground">{build.ram}</p>
          <p className="text-xs text-muted-foreground">RAM</p>
        </div>
        <div>
          <p className="font-semibold text-foreground">{build.disk}</p>
          <p className="text-xs text-muted-foreground">Disk</p>
        </div>
        <div>
          <p className="font-semibold" style={{ color: brandColor }}>
            {build.priceLabel}
          </p>
          <p className="text-xs text-muted-foreground">Server</p>
        </div>
      </div>
    </button>
  )
}

export default function LaunchServerModal(props: LaunchServerModalProps) {
  if (props.providerId === 'hetzner') {
    return (
      <LaunchHetznerModal
        isOpen={props.isOpen}
        onClose={props.onClose}
        clientId={props.clientId}
      />
    )
  }

  return <PendingProviderLaunchModal {...props} providerId={props.providerId} />
}

function PendingProviderLaunchModal({
  isOpen,
  onClose,
  providerId,
  clientId,
}: Omit<LaunchServerModalProps, 'providerId'> & {
  providerId: PendingLaunchProviderId
}) {
  const providerDetails = SERVER_LAUNCH_PROVIDER_DETAILS[providerId]
  const [selectedBuildId, setSelectedBuildId] = useState<string>(
    () => getDefaultServerLaunchBuild(providerId).id,
  )
  const [selectedClientId, setSelectedClientId] = useState(clientId ?? '')
  const [serverName, setServerName] = useState('')
  const [nameserverLabel, setNameserverLabel] = useState('')
  const [contaboPeriod, setContaboPeriod] =
    useState<ContaboContractPeriod>(1)
  const [acknowledgeContaboPurchase, setAcknowledgeContaboPurchase] =
    useState(false)
  const { data: clients } = useClients()
  const provisionMailServer = useProvisionMailServer()
  const {
    data: providers,
    isLoading: providersLoading,
    isError: providersErrorState,
  } = useInfrastructureProviders()

  const selectedBuild =
    providerDetails.builds.find((build) => build.id === selectedBuildId) ??
    providerDetails.builds[0]
  const provider = useMemo(
    () =>
      providers?.find(
        (item) => item.provider === providerId && item.isActive,
      ) ?? providers?.find((item) => item.provider === providerId),
    [providerId, providers],
  )
  const porkbunProvider = useMemo(
    () =>
      providers?.find((item) => item.provider === 'porkbun' && item.isActive) ??
      providers?.find((item) => item.provider === 'porkbun'),
    [providers],
  )
  const cloudflareProvider = useMemo(
    () =>
      providers?.find(
        (item) => item.provider === 'cloudflare' && item.isActive,
      ) ?? providers?.find((item) => item.provider === 'cloudflare'),
    [providers],
  )
  const selectedClient = clients?.find(
    (client) => client.id === selectedClientId,
  )
  const providerReady = Boolean(provider?.isActive && provider?.hasApiKey)
  const porkbunReady = Boolean(
    porkbunProvider?.isActive && porkbunProvider?.hasApiKey,
  )
  const cloudflareReady = Boolean(
    cloudflareProvider?.isActive && cloudflareProvider?.hasApiKey,
  )
  const isContabo = providerId === 'contabo'
  const requiresPorkbun = !isContabo
  const providerStatus = providersLoading
    ? 'loading'
    : providersErrorState
      ? 'error'
      : providerReady
        ? 'ready'
        : 'missing'
  const porkbunStatus = providersLoading
    ? 'loading'
    : providersErrorState
      ? 'error'
      : porkbunReady
        ? 'ready'
        : 'missing'
  const cloudflareStatus = providersLoading
    ? 'loading'
    : providersErrorState
      ? 'error'
      : cloudflareReady
        ? 'ready'
        : 'missing'
  const adapterReady = providerDetails.adapterStatus === 'verified'
  const label = slugifyLabel(
    nameserverLabel || selectedClient?.slug || selectedClient?.name || '',
  )
  const previewIteration = Math.max(Number(selectedClient?.serverCount ?? 0), 0)
  const previewHostLabel = label ? `${label}${previewIteration + 1}` : 'client1'
  const previewHostname = `${previewHostLabel}.${PLATFORM_ZONE}`
  const previewNameservers = buildDedicatedMailServerNameserverHosts(
    previewHostLabel,
    PLATFORM_ZONE,
  )
  const previewServerName =
    serverName.trim() || selectedClient?.name || previewHostLabel
  const canSubmit =
    adapterReady &&
    providerReady &&
    (requiresPorkbun ? porkbunReady : true) &&
    Boolean(selectedClientId) &&
    (!isContabo || acknowledgeContaboPurchase) &&
    !provisionMailServer.isPending

  const handleSubmit = async () => {
    if (!adapterReady) {
      toast.error(providerDetails.adapterNote)
      return
    }
    if (!selectedClientId) {
      toast.error(
        `Choose a client before launching ${providerDetails.menuLabel}`,
      )
      return
    }
    if (!providerReady || !provider) {
      toast.error(`Add a ${providerDetails.menuLabel} API token first`)
      return
    }
    if (requiresPorkbun && !porkbunReady) {
      toast.error('Add Porkbun API credentials before launching a server')
      return
    }
    if (isContabo && !acknowledgeContaboPurchase) {
      toast.error('Confirm the Contabo prepaid purchase terms first')
      return
    }
    if (nameserverLabel.trim() && !label) {
      toast.error('Use letters, numbers, and hyphens for the nameserver label')
      return
    }

    const toastId = toast.loading(
      `Launching ${providerDetails.menuLabel} mail server...`,
    )
    try {
      const result = await provisionMailServer.mutateAsync({
        provider: providerId,
        clientId: selectedClientId,
        providerId: provider.id,
        name: serverName.trim() || selectedClient?.name || undefined,
        nameserverLabel: label || undefined,
        buildId: selectedBuild.id,
        productId: isContabo ? selectedBuild.id : undefined,
        period: isContabo ? contaboPeriod : undefined,
        acknowledgePurchase: isContabo ? true : undefined,
        createFirewall: true,
        provisionNameservers: true,
        startAfterCreate: true,
      })

      if ('error' in result) {
        toast.error(result.error, { id: toastId })
        return
      }

      if ('queued' in result && result.queued) {
        toast.success(`${providerDetails.menuLabel} launch queued`, {
          id: toastId,
        })
      } else if ('server' in result) {
        toast.success(`${result.server.hostname} launched`, { id: toastId })
      }
      onClose()
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `${providerDetails.menuLabel} launch failed`,
        { id: toastId },
      )
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-3">
            <ServerProviderLogo
              providerId={providerId}
              size={36}
              className="h-9 w-9 rounded-md"
            />
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                Launch {providerDetails.menuLabel}
              </h2>
              <p className="text-sm text-muted-foreground">
                Select the lean VPS build for this provider.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto p-5">
          <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
            <div className="space-y-5">
              <div className="rounded-lg border border-border p-4">
                <div className="mb-4 flex flex-wrap gap-2">
                  <StatusPill
                    state={providerStatus}
                    label={`${providerDetails.menuLabel} API`}
                  />
                  <StatusPill
                    state={porkbunStatus}
                    label={isContabo ? 'Porkbun glue optional' : 'Porkbun glue'}
                  />
                  <StatusPill
                    state={cloudflareStatus}
                    label="Cloudflare parent DNS"
                  />
                  <StatusPill
                    state={adapterReady ? 'ready' : 'pending'}
                    label="Provision adapter"
                  />
                </div>

                {!adapterReady ? (
                  <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-medium">Launch path gated</p>
                        <p className="mt-1">{providerDetails.adapterNote}</p>
                      </div>
                    </div>
                  </div>
                ) : null}

                {!providerReady || (requiresPorkbun && !porkbunReady) ? (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    <div className="flex items-start gap-3">
                      <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-medium">
                          Provisioning credentials needed
                        </p>
                        <p className="mt-1">
                          Add {providerDetails.menuLabel}
                          {requiresPorkbun ? ' and Porkbun' : ''} credentials
                          before this provider can be tested.
                        </p>
                        <Link
                          href="/dashboard/settings"
                          className="mt-2 inline-flex text-sm font-medium underline"
                        >
                          Open Settings
                        </Link>
                      </div>
                    </div>
                  </div>
                ) : null}

                {isContabo ? (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-medium">
                          This purchases a prepaid Contabo instance
                        </p>
                        <p className="mt-1">
                          Cancellation stops billing at the end of the paid
                          term. The worker keeps a purchased instance on
                          post-purchase failure so it can be reinstalled rather
                          than bought again.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field
                  label="Client"
                  description="Each client gets a dedicated server, IP, and nameserver pair."
                >
                  <select
                    value={selectedClientId}
                    onChange={(event) =>
                      setSelectedClientId(event.target.value)
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                  >
                    <option value="">Select client...</option>
                    {clients?.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.name}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field
                  label="Server name"
                  description="Inventory/display name. Defaults to the selected client company name if left blank."
                >
                  <input
                    value={serverName}
                    onChange={(event) => setServerName(event.target.value)}
                    placeholder={selectedClient?.name || 'Morton Street'}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                  />
                </Field>
              </div>

              <Field
                label="Nameserver label"
                description="Used to generate the client hostname and dedicated ns1/ns2 records under smtpinfra.com."
              >
                <input
                  value={nameserverLabel}
                  onChange={(event) => setNameserverLabel(event.target.value)}
                  placeholder={selectedClient?.slug || 'fundable'}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                />
              </Field>

              <div className="grid gap-3 md:grid-cols-2">
                {providerDetails.builds.map((build) => (
                  <BuildOption
                    key={build.id}
                    build={build}
                    selected={selectedBuild.id === build.id}
                    brandColor={providerDetails.brandColor}
                    onSelect={() => setSelectedBuildId(build.id)}
                  />
                ))}
              </div>

              {isContabo ? (
                <div className="grid gap-4 md:grid-cols-2">
                  <Field
                    label="Contract term"
                    description="Contabo API terms are prepaid and non-refundable."
                  >
                    <select
                      value={String(contaboPeriod)}
                      onChange={(event) =>
                        setContaboPeriod(
                          Number(event.target.value) as ContaboContractPeriod,
                        )
                      }
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                    >
                      {CONTABO_CONTRACT_PERIODS.map((period) => (
                        <option key={period} value={String(period)}>
                          {period} month{period === 1 ? '' : 's'}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <label
                    className={cn(
                      'flex items-start gap-2 rounded-lg border p-3 text-sm',
                      acknowledgeContaboPurchase
                        ? 'border-border'
                        : 'border-amber-300 bg-amber-50/50',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={acknowledgeContaboPurchase}
                      onChange={(event) =>
                        setAcknowledgeContaboPurchase(event.target.checked)
                      }
                      className="mt-0.5"
                    />
                    <span className="text-foreground">
                      I understand this purchases a {contaboPeriod}-month
                      prepaid Contabo instance and cancellation is not an
                      immediate refund.
                    </span>
                  </label>
                </div>
              ) : null}

              {isContabo ? (
                <p className="text-xs text-muted-foreground">
                  {CONTABO_PRICING_NOTE}
                </p>
              ) : null}

              <div className="rounded-lg border border-border p-4">
                <p className="mb-3 font-semibold text-foreground">
                  Locked Provisioning
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    'Ubuntu 24.04',
                    'IPv4 and IPv6 required',
                    'Key-only SSH handoff',
                    'Porkbun glue records',
                    'PowerDNS authoritative DNS',
                    'PTR required before live sending',
                  ].map((item) => (
                    <div
                      key={item}
                      className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm text-foreground"
                    >
                      <Check className="h-3.5 w-3.5 text-green-600" />
                      {item}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <aside className="space-y-4">
              <div className="rounded-lg border border-border p-4">
                <p className="mb-3 font-semibold text-foreground">Preview</p>
                <SummaryRow label="Provider" value={providerDetails.name} />
                <SummaryRow label="Name" value={previewServerName} />
                <SummaryRow label="Server" value={selectedBuild.name} />
                <SummaryRow label="Hostname" value={previewHostname} />
                <SummaryRow label="IPv4" value="Dedicated" />
                <SummaryRow
                  label="IPv6"
                  value={isContabo ? 'If assigned' : 'Required'}
                />
                {isContabo ? (
                  <SummaryRow
                    label="Term"
                    value={`${contaboPeriod} month${contaboPeriod === 1 ? '' : 's'} prepaid`}
                  />
                ) : null}
                <SummaryRow
                  label="Total"
                  value={selectedBuild.priceLabel}
                  strong
                />
              </div>

              <div className="rounded-lg border border-border p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Globe2 className="h-4 w-4 text-muted-foreground" />
                  <p className="font-semibold text-foreground">Nameservers</p>
                </div>
                <div className="space-y-2">
                  {previewNameservers.map((nameserver) => (
                    <div
                      key={nameserver}
                      className="rounded-md bg-muted px-3 py-2 font-mono text-xs text-foreground"
                    >
                      {nameserver}
                    </div>
                  ))}
                </div>
              </div>
            </aside>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
          <p className="text-xs text-muted-foreground">
            {providerDetails.shortDescription}
          </p>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmit}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-opacity',
              !canSubmit && 'cursor-not-allowed opacity-50',
            )}
            style={{ backgroundColor: providerDetails.brandColor }}
          >
            <Server className="h-4 w-4" />
            {provisionMailServer.isPending ? 'Launching...' : 'Create server'}
          </button>
        </div>
      </div>
    </div>
  )
}
