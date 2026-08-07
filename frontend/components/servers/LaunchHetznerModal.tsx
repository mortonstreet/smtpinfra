'use client'

import { useMemo, useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  AlertTriangle,
  Check,
  Clipboard,
  Cpu,
  Globe2,
  HardDrive,
  KeyRound,
  LockKeyhole,
  MapPin,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useClients } from '@/hooks/api/useSettings'
import {
  buildDedicatedMailServerNameserverHosts,
  getAllowedHetznerLocationsForServerType,
  getDefaultHetznerLocationForServerType,
  HETZNER_LOCATION_DETAILS,
  HETZNER_LOCATION_IDS,
  normalizeHetznerLocationForServerType,
  type HetznerLocationId,
  type HetznerMailServerType,
} from '@shared/types'
import {
  useInfrastructureProviders,
  useProvisionHetznerMailServer,
  useProvisioningJobs,
  type ProvisioningJob,
} from '@/hooks/api/useInfrastructure'
import {
  useTestServerProvisioning,
  type ServerProvisioningResult,
} from '@/hooks/api/useServers'
import { cn } from '@/lib/utils'

type ServerTypeId = HetznerMailServerType

interface LaunchHetznerModalProps {
  isOpen: boolean
  onClose: () => void
  clientId?: string
}

type FormState = {
  clientId: string
  serverName: string
  nameserverLabel: string
  serverType: ServerTypeId
  location: HetznerLocationId
  sshKeyIds: string
}

type Nameserver = {
  host: string
  ip?: string
  ipv6?: string
}

type SshConfigSummary = {
  ipv6Address?: string | null
  nameservers?: Nameserver[]
}

type LaunchSummary = {
  job: ProvisioningJob
  server: {
    id: string
    name: string
    hostname: string
    ipAddress: string
    sshConfig?: SshConfigSummary | string | null
  }
}

type VerificationState = {
  status: 'idle' | 'running' | 'success' | 'failed'
  stage?: 'ssh' | 'mail_stack' | 'done'
  result?: ServerProvisioningResult
  error?: string
}

const HETZNER_RED = '#d50c2d'
const PLATFORM_ZONE = 'smtpinfra.com'
const IPV4_PRICE = 0.6

const SERVER_TYPES: Array<{
  id: ServerTypeId
  name: string
  description: string
  vcpu: string
  ram: string
  disk: string
  priceLabel: string
  monthlyPrice?: number
  budgetTier: 'usd_5' | 'usd_6'
}> = [
  {
    id: 'cax11',
    name: 'CAX11',
    description: 'Lowest-cost isolated client server.',
    vcpu: '2',
    ram: '4 GB',
    disk: '40 GB',
    priceLabel: '$5.49/mo',
    monthlyPrice: 5.49,
    budgetTier: 'usd_5',
  },
  {
    id: 'cx33',
    name: 'CX33',
    description: 'More CPU and RAM for higher mailbox volume.',
    vcpu: '4',
    ram: '8 GB',
    disk: '80 GB',
    priceLabel: 'CX33 rate',
    budgetTier: 'usd_6',
  },
]

const REQUIRED_SERVICES = [
  'Postfix',
  'Dovecot',
  'PowerDNS',
  'OpenDKIM',
  'OpenDMARC',
  'Rspamd',
  'Fail2ban',
]

const READINESS_POLL_ATTEMPTS = 90
const READINESS_POLL_INTERVAL_MS = 10000

const FIREWALL_RULES = [
  'SSH 22/tcp',
  'SMTP 25, 465, 587/tcp',
  'DNS 53/tcp and 53/udp',
  'HTTPS 443/tcp',
  'IMAP 993/tcp',
]

const JOB_STAGES = [
  {
    id: 'creating_hetzner_server',
    label: 'Hetzner server purchase',
    detail: 'Creating the selected server type in the chosen Hetzner location.',
  },
  {
    id: 'configuring_rdns',
    label: 'IPv4 and IPv6 PTR',
    detail: 'Setting reverse DNS to the generated hostname.',
  },
  {
    id: 'configuring_firewall',
    label: 'Firewall',
    detail: 'Applying SSH, SMTP, DNS, HTTPS, and IMAP rules.',
  },
  {
    id: 'configuring_nameservers',
    label: 'Porkbun glue records',
    detail: 'Creating registrar glue for the dedicated nameservers.',
  },
  {
    id: 'publishing_platform_dns',
    label: 'PowerDNS records',
    detail: 'Publishing hostname and nameserver A/AAAA records.',
  },
  {
    id: 'creating_server_inventory',
    label: 'Server dashboard',
    detail: 'Saving IPs, SSH settings, and nameservers.',
  },
] as const

const VERIFICATION_STAGES = [
  {
    id: 'ssh',
    label: 'SSH handoff',
    detail: 'Waiting for the provision user and key-only SSH.',
  },
  {
    id: 'mail_stack',
    label: 'Mail stack readiness',
    detail: 'Checking Dovecot, Postfix, OpenDKIM, OpenDMARC, and PowerDNS.',
  },
  {
    id: 'done',
    label: 'Inbox provisioning ready',
    detail: 'Mailbox helper scripts and health checks passed.',
  },
] as const

const initialForm = (clientId?: string): FormState => ({
  clientId: clientId ?? '',
  serverName: '',
  nameserverLabel: '',
  serverType: 'cx33',
  location: getDefaultHetznerLocationForServerType('cx33'),
  sshKeyIds: '',
})

const slugifyLabel = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

const parseSshKeyIds = (value: string) =>
  value
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => (/^\d+$/.test(item) ? Number(item) : item))

const formatDate = (value?: string | null) => {
  if (!value) return 'Not verified yet'
  return new Date(value).toLocaleString()
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const parseSshConfig = (
  value: LaunchSummary['server']['sshConfig'],
): SshConfigSummary => {
  const raw = typeof value === 'string' ? tryParseJson(value) : value
  if (!isRecord(raw)) return {}

  const nameservers = Array.isArray(raw.nameservers)
    ? raw.nameservers
        .filter(isRecord)
        .map((item) => ({
          host: typeof item.host === 'string' ? item.host : '',
          ip: typeof item.ip === 'string' ? item.ip : undefined,
        }))
        .filter((item) => item.host)
    : undefined

  return {
    ipv6Address:
      typeof raw.ipv6Address === 'string' ? raw.ipv6Address : undefined,
    nameservers,
  }
}

const tryParseJson = (value: string) => {
  try {
    return JSON.parse(value) as unknown
  } catch {
    return undefined
  }
}

const wait = (ms: number) =>
  new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })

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
      {description && (
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      )}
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
  state: 'ready' | 'missing' | 'loading' | 'error'
  label: string
}) {
  const copy =
    state === 'ready'
      ? 'Ready'
      : state === 'loading'
        ? 'Loading'
        : state === 'error'
          ? 'Unavailable'
          : 'Missing'

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-1 text-xs font-medium',
        state === 'ready' && 'bg-green-100 text-green-700',
        state === 'missing' && 'bg-amber-100 text-amber-800',
        state === 'loading' && 'bg-slate-100 text-slate-700',
        state === 'error' && 'bg-red-100 text-red-700',
      )}
    >
      {copy}: {label}
    </span>
  )
}

function ProgressStage({
  label,
  detail,
  state,
}: {
  label: string
  detail: string
  state: 'active' | 'done' | 'waiting' | 'failed'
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

function LaunchProgress({
  currentStep,
  verification,
}: {
  currentStep?: string | null
  verification: VerificationState
}) {
  const currentJobIndex = JOB_STAGES.findIndex(
    (stage) => stage.id === currentStep,
  )
  const jobIndex = currentJobIndex >= 0 ? currentJobIndex : 0
  const verificationIndex = VERIFICATION_STAGES.findIndex(
    (stage) => stage.id === verification.stage,
  )

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="text-sm font-semibold text-foreground">
        Provisioning stages
      </p>
      <div className="grid gap-2">
        {JOB_STAGES.map((stage, index) => (
          <ProgressStage
            key={stage.id}
            label={stage.label}
            detail={stage.detail}
            state={
              verification.status !== 'idle' || currentStep === 'completed'
                ? 'done'
                : index < jobIndex
                  ? 'done'
                  : index === jobIndex
                    ? 'active'
                    : 'waiting'
            }
          />
        ))}
        {VERIFICATION_STAGES.map((stage, index) => (
          <ProgressStage
            key={stage.id}
            label={stage.label}
            detail={stage.detail}
            state={
              verification.status === 'failed' && index === verificationIndex
                ? 'failed'
                : verification.status === 'success' ||
                    (verification.status === 'running' &&
                      index < verificationIndex)
                  ? 'done'
                  : verification.status === 'running' &&
                      index === verificationIndex
                    ? 'active'
                    : 'waiting'
            }
          />
        ))}
      </div>
      {verification.error ? (
        <p className="text-xs text-destructive">{verification.error}</p>
      ) : null}
    </div>
  )
}

function ProvisioningSummary({
  summary,
  verification,
  onReset,
}: {
  summary: LaunchSummary
  verification: VerificationState
  onReset: () => void
}) {
  const sshConfig = parseSshConfig(summary.server.sshConfig)
  const jobResult = isRecord(summary.job.result) ? summary.job.result : {}
  const jobInput = isRecord(summary.job.input) ? summary.job.input : {}
  const publicIpv6 =
    sshConfig.ipv6Address ||
    (typeof jobResult.publicIpv6 === 'string' ? jobResult.publicIpv6 : null)
  const provisionedLocation =
    typeof jobInput.location === 'string' &&
    jobInput.location in HETZNER_LOCATION_DETAILS
      ? HETZNER_LOCATION_DETAILS[jobInput.location as HetznerLocationId].name
      : 'Selected Hetzner location'
  const nameservers = sshConfig.nameservers ?? []
  const copyText = nameservers.map((nameserver) => nameserver.host).join('\n')

  const copyNameservers = async () => {
    if (!copyText) return
    await navigator.clipboard.writeText(copyText)
    toast.success('Nameservers copied')
  }

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">
        <div className="flex items-start gap-3">
          <Check className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Hetzner server launched</p>
            <p className="mt-1">
              {summary.server.hostname} is in server inventory with its
              dedicated IPs and mail provisioning settings.
              {verification.status === 'success'
                ? ' SSH and inbox provisioning checks passed.'
                : ''}
            </p>
          </div>
        </div>
      </div>

      {verification.status === 'running' || verification.status === 'failed' ? (
        <LaunchProgress currentStep="completed" verification={verification} />
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-border p-4">
          <p className="mb-3 font-semibold text-foreground">Send To Client</p>
          {nameservers.length > 0 ? (
            <div className="space-y-2">
              {nameservers.map((nameserver) => (
                <div
                  key={nameserver.host}
                  className="rounded-md bg-muted px-3 py-2 font-mono text-sm text-foreground"
                >
                  {nameserver.host}
                </div>
              ))}
              <button
                type="button"
                onClick={copyNameservers}
                className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Clipboard className="h-4 w-4" />
                Copy nameservers
              </button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nameservers were not returned in the server SSH config.
            </p>
          )}
        </div>

        <div className="rounded-lg border border-border p-4">
          <p className="mb-3 font-semibold text-foreground">
            Provisioned Settings
          </p>
          <SummaryRow label="Server" value={summary.server.name} />
          <SummaryRow label="Location" value={provisionedLocation} />
          <SummaryRow label="Hostname" value={summary.server.hostname} />
          <SummaryRow label="IPv4" value={summary.server.ipAddress} strong />
          <SummaryRow label="IPv6" value={publicIpv6 || 'Pending from API'} />
          <SummaryRow label="SSH" value="Provision user, key-only login" />
          <SummaryRow label="Firewall" value="Managed mail rules enforced" />
          <SummaryRow
            label="Porkbun glue"
            value="Requested for smtpinfra.com"
          />
        </div>
      </div>

      <div className="rounded-lg border border-border p-4">
        <p className="mb-3 font-semibold text-foreground">Mail Stack</p>
        <div className="flex flex-wrap gap-2">
          {REQUIRED_SERVICES.map((service) => (
            <span
              key={service}
              className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground"
            >
              {service}
            </span>
          ))}
        </div>
      </div>

      <div className="flex justify-end gap-3">
        <button
          type="button"
          onClick={onReset}
          className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
        >
          Launch another
        </button>
      </div>
    </div>
  )
}

export default function LaunchHetznerModal({
  isOpen,
  onClose,
  clientId,
}: LaunchHetznerModalProps) {
  const [form, setForm] = useState<FormState>(() => initialForm(clientId))
  const [launchSummary, setLaunchSummary] = useState<LaunchSummary | null>(null)
  const [trackingClientId, setTrackingClientId] = useState(clientId ?? '')
  const [verification, setVerification] = useState<VerificationState>({
    status: 'idle',
  })
  const { data: clients } = useClients()
  const {
    data: providers,
    isLoading: providersLoading,
    isError: providersErrorState,
    error: providersError,
  } = useInfrastructureProviders()
  const provisionHetzner = useProvisionHetznerMailServer()
  const testProvisioning = useTestServerProvisioning()
  const { data: runningJobs } = useProvisioningJobs({
    clientId: trackingClientId || '__none__',
    status: 'running',
    limit: 3,
  })

  const provider = useMemo(
    () =>
      providers?.find((item) => item.provider === 'hetzner' && item.isActive) ??
      providers?.find((item) => item.provider === 'hetzner'),
    [providers],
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

  const selectedClient = clients?.find((client) => client.id === form.clientId)
  const selectedServerType =
    SERVER_TYPES.find((option) => option.id === form.serverType) ??
    SERVER_TYPES[0]
  const availableLocationIds = getAllowedHetznerLocationsForServerType(
    form.serverType,
  )
  const selectedLocation =
    HETZNER_LOCATION_DETAILS[
      normalizeHetznerLocationForServerType(form.serverType, form.location)
    ]
  const providerReady = Boolean(provider?.isActive && provider?.hasApiKey)
  const porkbunReady = Boolean(
    porkbunProvider?.isActive && porkbunProvider?.hasApiKey,
  )
  const cloudflareReady = Boolean(
    cloudflareProvider?.isActive && cloudflareProvider?.hasApiKey,
  )
  const providerErrorMessage =
    providersError instanceof Error
      ? providersError.message
      : 'Provider status could not be loaded from the backend.'
  const providerStatus =
    providersLoading
      ? 'loading'
      : providersErrorState
        ? 'error'
        : providerReady
          ? 'ready'
          : 'missing'
  const porkbunStatus =
    providersLoading
      ? 'loading'
      : providersErrorState
        ? 'error'
        : porkbunReady
          ? 'ready'
          : 'missing'
  const providerSource =
    provider?.source === 'environment' ? 'Coolify env' : 'Settings'
  const label = slugifyLabel(
    form.nameserverLabel || selectedClient?.slug || selectedClient?.name || '',
  )
  const previewIteration = Math.max(Number(selectedClient?.serverCount ?? 0), 0)
  const previewHostLabel = label ? `${label}${previewIteration + 1}` : 'client1'
  const previewHostname = `${previewHostLabel}.${PLATFORM_ZONE}`
  const previewNameservers = buildDedicatedMailServerNameserverHosts(
    previewHostLabel,
    PLATFORM_ZONE,
  )
  const monthlyTotal =
    selectedServerType.monthlyPrice !== undefined
      ? `$${(selectedServerType.monthlyPrice + IPV4_PRICE).toFixed(2)}/mo`
      : `${selectedServerType.priceLabel} + $${IPV4_PRICE.toFixed(2)} IPv4`
  const previewServerName =
    form.serverName.trim() || selectedClient?.name || previewHostLabel
  const activeJob = runningJobs?.[0]
  const currentStep =
    activeJob?.currentStep ??
    (provisionHetzner.isPending ? 'creating_hetzner_server' : null)

  const setFormValue = <Key extends keyof FormState>(
    key: Key,
    value: FormState[Key],
  ) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const resetForm = () => {
    setForm(initialForm(clientId))
    setLaunchSummary(null)
    setTrackingClientId(clientId ?? '')
    setVerification({ status: 'idle' })
  }

  const handleClose = () => {
    resetForm()
    onClose()
  }

  const verifyServerReadiness = async (serverId: string) => {
    setVerification({ status: 'running', stage: 'ssh' })
    let lastResult: ServerProvisioningResult | undefined

    for (let attempt = 0; attempt < READINESS_POLL_ATTEMPTS; attempt += 1) {
      try {
        const result = await testProvisioning.mutateAsync(serverId)
        lastResult = result
        const sshStep = result.steps.find((step) => step.step === 'ssh')
        const mailHealthStep = result.steps.find(
          (step) => step.step === 'mail_health',
        )
        const nextStage =
          result.success || mailHealthStep?.success
            ? 'done'
            : sshStep?.success
              ? 'mail_stack'
              : 'ssh'

        setVerification({
          status: result.success ? 'success' : 'running',
          stage: nextStage,
          result,
        })

        if (result.success) return
      } catch (error) {
        setVerification({
          status: 'running',
          stage: 'ssh',
          error:
            error instanceof Error
              ? error.message
              : 'Provisioning verification failed',
        })
      }

      await wait(READINESS_POLL_INTERVAL_MS)
    }

    setVerification({
      status: 'failed',
      stage: lastResult?.steps.some(
        (step) => step.step === 'ssh' && step.success,
      )
        ? 'mail_stack'
        : 'ssh',
      result: lastResult,
      error:
        lastResult?.steps.find((step) => !step.success)?.error ||
        'Timed out after 15 minutes waiting for SSH and mail stack readiness',
    })
  }

  const handleSubmit = async () => {
    if (!form.clientId) {
      toast.error('Choose a client before launching a Hetzner server')
      return
    }
    if (providersErrorState) {
      toast.error(
        providersError instanceof Error
          ? providersError.message
          : 'Unable to load infrastructure provider status from the backend',
      )
      return
    }
    if (!providerReady || !provider) {
      toast.error('Add a Hetzner API token in Coolify env or Settings first')
      return
    }
    if (!porkbunReady) {
      toast.error(
        'Add Porkbun API credentials in Coolify env or Settings first',
      )
      return
    }
    if (form.nameserverLabel.trim() && !label) {
      toast.error('Use letters, numbers, and hyphens for the nameserver label')
      return
    }

    const toastId = toast.loading('Launching isolated Hetzner mail server...')
    setTrackingClientId(form.clientId)
    setVerification({ status: 'idle' })
    try {
      const result = await provisionHetzner.mutateAsync({
        clientId: form.clientId,
        providerId: provider.id,
        name: form.serverName.trim() || selectedClient?.name || undefined,
        nameserverLabel: label || undefined,
        location: normalizeHetznerLocationForServerType(
          form.serverType,
          form.location,
        ),
        serverType: form.serverType,
        budgetTier: selectedServerType.budgetTier,
        image: 'ubuntu-24.04',
        sshKeyIds: parseSshKeyIds(form.sshKeyIds),
        createFirewall: true,
        provisionNameservers: true,
        startAfterCreate: true,
      })

      if ('error' in result) {
        toast.error(result.error, { id: toastId })
        return
      }

      setLaunchSummary(result)
      toast.success(`${result.server.hostname} launched`, { id: toastId })
      void verifyServerReadiness(result.server.id)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Hetzner launch failed',
        { id: toastId },
      )
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-3">
            <Image
              src="/hetzner-logo.svg"
              alt="Hetzner"
              width={36}
              height={36}
              className="h-9 w-9 rounded-md"
            />
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                Launch Hetzner
              </h2>
              <p className="text-sm text-muted-foreground">
                One dedicated mail server per client, provisioned in a supported
                Hetzner location.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto p-5">
          {launchSummary ? (
            <ProvisioningSummary
              summary={launchSummary}
              verification={verification}
              onReset={resetForm}
            />
          ) : (
            <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
              <div className="space-y-5">
                <div className="rounded-lg border border-border p-4">
                  <div className="mb-4 flex flex-wrap gap-2">
                    <StatusPill state={providerStatus} label="Hetzner API" />
                    <StatusPill state={porkbunStatus} label="Porkbun glue" />
                    <span className="inline-flex items-center rounded-full bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
                      Cloudflare parent DNS:{' '}
                      {cloudflareReady ? 'connected' : 'optional'}
                    </span>
                  </div>
                  {providersErrorState ? (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <p className="font-medium">
                            Unable to load provisioning credential status
                          </p>
                          <p className="mt-1">
                            The frontend could not confirm provider status from
                            the backend. This can be an auth, CORS, API, or
                            backend error rather than missing env vars.
                          </p>
                          <p className="mt-2 break-words text-xs text-red-800/90">
                            {providerErrorMessage}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : !providerReady || !porkbunReady ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      <div className="flex items-start gap-3">
                        <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <p className="font-medium">
                            Provisioning credentials needed
                          </p>
                          <p className="mt-1">
                            Hetzner and Porkbun can be loaded from Coolify env
                            or saved in Settings.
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
                </div>

                {(provisionHetzner.isPending ||
                  verification.status === 'running') && (
                  <LaunchProgress
                    currentStep={currentStep}
                    verification={verification}
                  />
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  <Field
                    label="Client"
                    description="Each client gets a dedicated server, IP, and nameserver pair."
                  >
                    <select
                      value={form.clientId}
                      onChange={(event) =>
                        setFormValue('clientId', event.target.value)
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
                      value={form.serverName}
                      onChange={(event) =>
                        setFormValue('serverName', event.target.value)
                      }
                      placeholder={selectedClient?.name || 'Morton Street'}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                    />
                  </Field>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <Field
                    label="Nameserver label"
                    description="Example: mortonstreet creates mortonstreet1.smtpinfra.com with ns1.mortonstreet1/ns2.mortonstreet1 under smtpinfra.com."
                  >
                    <input
                      value={form.nameserverLabel}
                      onChange={(event) =>
                        setFormValue('nameserverLabel', event.target.value)
                      }
                      placeholder={selectedClient?.slug || 'fundable'}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                    />
                  </Field>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  {SERVER_TYPES.map((option) => {
                    const selected = form.serverType === option.id
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            serverType: option.id,
                            location: normalizeHetznerLocationForServerType(
                              option.id,
                              current.location,
                            ),
                          }))
                        }
                        className={cn(
                          'rounded-lg border bg-card p-4 text-left transition-colors hover:border-foreground/30',
                          selected && 'bg-primary/5',
                        )}
                        style={
                          selected ? { borderColor: HETZNER_RED } : undefined
                        }
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold text-foreground">
                              {option.name}
                            </p>
                            <p className="mt-1 text-sm text-muted-foreground">
                              {option.description}
                            </p>
                          </div>
                          {selected && (
                            <Check
                              className="h-4 w-4 shrink-0"
                              style={{ color: HETZNER_RED }}
                            />
                          )}
                        </div>
                        <div className="mt-4 grid grid-cols-4 gap-2 text-sm">
                          <div>
                            <p className="font-semibold text-foreground">
                              {option.vcpu}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              vCPU
                            </p>
                          </div>
                          <div>
                            <p className="font-semibold text-foreground">
                              {option.ram}
                            </p>
                            <p className="text-xs text-muted-foreground">RAM</p>
                          </div>
                          <div>
                            <p className="font-semibold text-foreground">
                              {option.disk}
                            </p>
                            <p className="text-xs text-muted-foreground">SSD</p>
                          </div>
                          <div>
                            <p
                              className="font-semibold"
                              style={{ color: HETZNER_RED }}
                            >
                              {option.priceLabel}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Server
                            </p>
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>

                <Field
                  label="Location"
                  description={
                    form.serverType === 'cax11'
                      ? 'CAX11 is only available in Nuremberg, Falkenstein, and Helsinki.'
                      : 'Pick a supported Hetzner region for this server type.'
                  }
                >
                  <div className="grid gap-3 md:grid-cols-2">
                    {HETZNER_LOCATION_IDS.map((locationId) => {
                      const location = HETZNER_LOCATION_DETAILS[locationId]
                      const supported = availableLocationIds.includes(locationId)
                      const selected = form.location === locationId

                      return (
                        <button
                          key={locationId}
                          type="button"
                          disabled={!supported}
                          onClick={() => setFormValue('location', locationId)}
                          className={cn(
                            'rounded-lg border bg-card p-4 text-left transition-colors',
                            supported && 'hover:border-foreground/30',
                            !supported && 'cursor-not-allowed opacity-45',
                            selected && 'bg-primary/5',
                          )}
                          style={
                            selected ? { borderColor: HETZNER_RED } : undefined
                          }
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="font-semibold text-foreground">
                                {location.name}
                              </p>
                              <p className="mt-1 text-sm text-muted-foreground">
                                {location.zone}
                              </p>
                            </div>
                            {selected && supported ? (
                              <Check
                                className="h-4 w-4 shrink-0"
                                style={{ color: HETZNER_RED }}
                              />
                            ) : null}
                          </div>
                          {!supported ? (
                            <p className="mt-3 text-xs text-muted-foreground">
                              Unavailable for {selectedServerType.name}
                            </p>
                          ) : (
                            <p className="mt-3 text-xs text-muted-foreground">
                              {location.region}
                            </p>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </Field>

                <Field
                  label="SSH key IDs"
                  description="Optional. Leave blank to use HETZNER_DEFAULT_SSH_KEY_IDS from env."
                >
                  <input
                    value={form.sshKeyIds}
                    onChange={(event) =>
                      setFormValue('sshKeyIds', event.target.value)
                    }
                    placeholder="1234567, 9876543"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                  />
                </Field>

                <div className="rounded-lg border border-border p-4">
                  <p className="mb-3 font-semibold text-foreground">
                    Locked Provisioning
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {[
                      selectedLocation.name,
                      'Ubuntu 24.04',
                      'IPv4 and IPv6 enabled',
                      'Key-only SSH',
                      'Porkbun glue records',
                      'PowerDNS authoritative DNS',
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
                  <SummaryRow label="Name" value={previewServerName} />
                  <SummaryRow label="Server" value={selectedServerType.name} />
                  <SummaryRow label="Location" value={selectedLocation.name} />
                  <SummaryRow label="Hostname" value={previewHostname} />
                  <SummaryRow label="IPv4" value="Dedicated" />
                  <SummaryRow label="IPv6" value="Enabled" />
                  <SummaryRow label="Total" value={monthlyTotal} strong />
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

                <div className="rounded-lg border border-border p-4">
                  <p className="mb-3 font-semibold text-foreground">Firewall</p>
                  <div className="space-y-2">
                    {FIREWALL_RULES.map((rule) => (
                      <div
                        key={rule}
                        className="flex items-center gap-2 text-sm text-muted-foreground"
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-green-600" />
                        {rule}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-border p-4">
                  <p className="mb-3 font-semibold text-foreground">Services</p>
                  <div className="flex flex-wrap gap-2">
                    {REQUIRED_SERVICES.map((service) => (
                      <span
                        key={service}
                        className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground"
                      >
                        {service}
                      </span>
                    ))}
                  </div>
                </div>
              </aside>
            </div>
          )}
        </div>

        {!launchSummary && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {selectedLocation.code}
              </span>
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3.5 w-3.5" />
                {selectedServerType.name}
              </span>
              <span className="inline-flex items-center gap-1">
                <HardDrive className="h-3.5 w-3.5" />
                IPv4 + IPv6
              </span>
              <span className="inline-flex items-center gap-1">
                <KeyRound className="h-3.5 w-3.5" />
                {provider?.source === 'environment'
                  ? providerSource
                  : formatDate(provider?.lastVerifiedAt)}
              </span>
            </div>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={
                  providersLoading ||
                  providersErrorState ||
                  provisionHetzner.isPending ||
                  !form.clientId ||
                  !providerReady ||
                !porkbunReady
              }
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              style={{ backgroundColor: HETZNER_RED }}
            >
              <Server className="h-4 w-4" />
              {provisionHetzner.isPending ? 'Launching...' : 'Create server'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
