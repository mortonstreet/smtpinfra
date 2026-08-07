'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  Check,
  Clipboard,
  Globe2,
  LockKeyhole,
  Server,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useClients } from '@/hooks/api/useSettings'
import {
  useInfrastructureProviders,
  useProvisioningJob,
  useProvisionMailServer,
  type ProvisioningJob,
} from '@/hooks/api/useInfrastructure'
import {
  useServer,
  useTestServerProvisioning,
  type Server as InventoryServer,
  type ServerProvisioningResult,
} from '@/hooks/api/useServers'
import { cn } from '@/lib/utils'
import {
  buildDedicatedMailServerNameserverHosts,
  CONTABO_CONTRACT_PERIODS,
  CONTABO_PRICING_NOTE,
  getDefaultServerLaunchBuild,
  SERVER_LAUNCH_PROVIDER_DETAILS,
  type ContaboContractPeriod,
  type ServerLaunchBuild,
  type ServerLaunchProviderDetails,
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

type VerificationState = {
  status: 'idle' | 'running' | 'success' | 'failed'
  stage?: 'ssh' | 'mail_stack' | 'done'
  result?: ServerProvisioningResult
  error?: string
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

type LaunchStage = {
  id: string
  label: string
  detail: string
}

type ProviderLaunchSummary = {
  providerId: PendingLaunchProviderId
  job: ProvisioningJob
  server?: InventoryServer
  build: ServerLaunchBuild
  previewServerName: string
  previewHostname: string
  previewNameservers: readonly string[]
  contaboPeriod?: ContaboContractPeriod
}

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

const PROVIDER_JOB_STAGES: Partial<
  Record<PendingLaunchProviderId, readonly LaunchStage[]>
> = {
  contabo: [
    {
      id: 'queued',
      label: 'Queued worker',
      detail: 'Handing the prepaid Contabo launch to the background worker.',
    },
    {
      id: 'preflight',
      label: 'Contabo preflight',
      detail: 'Checking OAuth, image, SSH keys, and DNS publisher access.',
    },
    {
      id: 'creating_contabo_instance',
      label: 'Contabo purchase',
      detail: 'Creating or reinstalling the selected prepaid VPS instance.',
    },
    {
      id: 'waiting_for_instance',
      label: 'Instance boot',
      detail: 'Waiting for Contabo to report a running server and public IP.',
    },
    {
      id: 'configuring_rdns',
      label: 'PTR records',
      detail: 'Setting reverse DNS for the assigned IPv4 and IPv6 addresses.',
    },
    {
      id: 'configuring_nameservers',
      label: 'Nameserver glue',
      detail:
        'Publishing dedicated ns1/ns2 glue where automation is available.',
    },
    {
      id: 'publishing_platform_dns',
      label: 'Platform DNS records',
      detail: 'Publishing hostname and nameserver A/AAAA records.',
    },
    {
      id: 'creating_server_inventory',
      label: 'Server dashboard',
      detail: 'Saving IPs, SSH settings, nameservers, and reputation target.',
    },
  ],
  vultr: [
    {
      id: 'creating_vultr_firewall',
      label: 'Vultr firewall',
      detail: 'Creating the managed SSH, SMTP, DNS, HTTPS, and IMAP rules.',
    },
    {
      id: 'creating_vultr_server',
      label: 'Vultr server create',
      detail: 'Creating the selected compute instance with cloud-init.',
    },
    {
      id: 'waiting_for_vultr_server',
      label: 'Instance boot',
      detail: 'Waiting for Vultr to return public IPv4 and IPv6 addresses.',
    },
    {
      id: 'configuring_rdns',
      label: 'PTR records',
      detail: 'Setting reverse DNS for the assigned IPv4 and IPv6 addresses.',
    },
    {
      id: 'configuring_nameservers',
      label: 'Nameserver glue',
      detail: 'Publishing dedicated ns1/ns2 glue records.',
    },
    {
      id: 'publishing_platform_dns',
      label: 'Platform DNS records',
      detail: 'Publishing hostname and nameserver A/AAAA records.',
    },
    {
      id: 'creating_server_inventory',
      label: 'Server dashboard',
      detail: 'Saving IPs, SSH settings, nameservers, and reputation target.',
    },
  ],
}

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

const FALLBACK_JOB_STAGES = [
  {
    id: 'queued',
    label: 'Queued launch',
    detail: 'Waiting for the provider provisioning worker.',
  },
  {
    id: 'creating_server_inventory',
    label: 'Server dashboard',
    detail: 'Saving the provisioned server into inventory.',
  },
] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const tryParseJson = (value: string) => {
  try {
    return JSON.parse(value) as unknown
  } catch {
    return undefined
  }
}

const parseSshConfig = (
  value: InventoryServer['sshConfig'] | undefined | null,
): SshConfigSummary => {
  const raw = typeof value === 'string' ? tryParseJson(value) : value
  if (!isRecord(raw)) return {}

  const nameservers = Array.isArray(raw.nameservers)
    ? raw.nameservers
        .filter(isRecord)
        .map((item) => ({
          host: typeof item.host === 'string' ? item.host : '',
          ip: typeof item.ip === 'string' ? item.ip : undefined,
          ipv6: typeof item.ipv6 === 'string' ? item.ipv6 : undefined,
        }))
        .filter((item) => item.host)
    : undefined

  return {
    ipv6Address:
      typeof raw.ipv6Address === 'string' ? raw.ipv6Address : undefined,
    nameservers,
  }
}

const getStringValue = (value: unknown) => {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  return undefined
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

function ProviderLaunchProgress({
  providerId,
  currentStep,
  jobStatus,
  verification,
}: {
  providerId: PendingLaunchProviderId
  currentStep?: string | null
  jobStatus?: string | null
  verification: VerificationState
}) {
  const jobStages = PROVIDER_JOB_STAGES[providerId] ?? FALLBACK_JOB_STAGES
  const currentJobIndex = jobStages.findIndex(
    (stage) => stage.id === currentStep,
  )
  const jobIndex = currentJobIndex >= 0 ? currentJobIndex : 0
  const jobComplete =
    jobStatus === 'completed' ||
    currentStep === 'completed' ||
    verification.status !== 'idle'
  const jobFailed = jobStatus === 'failed'
  const verificationIndex = VERIFICATION_STAGES.findIndex(
    (stage) => stage.id === verification.stage,
  )

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="text-sm font-semibold text-foreground">
        Provisioning stages
      </p>
      <div className="grid gap-2">
        {jobStages.map((stage, index) => (
          <ProgressStage
            key={stage.id}
            label={stage.label}
            detail={stage.detail}
            state={
              jobFailed && index === jobIndex
                ? 'failed'
                : jobComplete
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

function ProviderProvisioningSummary({
  summary,
  providerDetails,
  verification,
  onReset,
}: {
  summary: ProviderLaunchSummary
  providerDetails: ServerLaunchProviderDetails
  verification: VerificationState
  onReset: () => void
}) {
  const sshConfig = parseSshConfig(summary.server?.sshConfig)
  const jobInput = isRecord(summary.job.input) ? summary.job.input : {}
  const jobResult = isRecord(summary.job.result) ? summary.job.result : {}
  const hostname =
    summary.server?.hostname ??
    getStringValue(jobInput.hostname) ??
    summary.previewHostname
  const publicIp =
    summary.server?.ipAddress ?? getStringValue(jobResult.publicIp) ?? 'Pending'
  const publicIpv6 =
    sshConfig.ipv6Address ??
    getStringValue(jobResult.publicIpv6) ??
    (summary.providerId === 'contabo' ? 'If assigned' : 'Pending')
  const provisionedLocation =
    getStringValue(jobInput.region) ??
    getStringValue(jobInput.location) ??
    'Selected region'
  const nameservers =
    sshConfig.nameservers ??
    summary.previewNameservers.map((host) => ({ host }))
  const copyText = nameservers.map((nameserver) => nameserver.host).join('\n')
  const warnings = Array.isArray(jobResult.warnings)
    ? jobResult.warnings.filter(
        (warning): warning is string => typeof warning === 'string',
      )
    : []
  const termMonths = Number(
    summary.contaboPeriod ?? getStringValue(jobInput.period) ?? 1,
  )
  const failed = summary.job.status === 'failed'
  const isQueued = !summary.server && summary.job.status !== 'failed'

  const copyNameservers = async () => {
    if (!copyText) return
    await navigator.clipboard.writeText(copyText)
    toast.success('Nameservers copied')
  }

  return (
    <div className="space-y-5">
      <div
        className={cn(
          'rounded-lg border p-4 text-sm',
          failed
            ? 'border-destructive/30 bg-destructive/5 text-destructive'
            : isQueued
              ? 'border-blue-200 bg-blue-50 text-blue-950'
              : 'border-green-200 bg-green-50 text-green-900',
        )}
      >
        <div className="flex items-start gap-3">
          {failed ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Check className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <div>
            <p className="font-semibold">
              {failed
                ? `${providerDetails.menuLabel} launch failed`
                : isQueued
                  ? `${providerDetails.menuLabel} launch in progress`
                  : `${providerDetails.menuLabel} server launched`}
            </p>
            <p className="mt-1">
              {failed
                ? summary.job.errorMessage ||
                  'Provisioning stopped before the server was ready.'
                : isQueued
                  ? `${hostname} is moving through provider provisioning, DNS, inventory, and readiness checks.`
                  : `${hostname} is in server inventory with dedicated IPs and mail provisioning settings.`}
              {verification.status === 'success'
                ? ' SSH and inbox provisioning checks passed.'
                : ''}
            </p>
          </div>
        </div>
      </div>

      <ProviderLaunchProgress
        providerId={summary.providerId}
        currentStep={summary.job.currentStep}
        jobStatus={summary.job.status}
        verification={verification}
      />

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-border p-4">
          <p className="mb-3 font-semibold text-foreground">Send To Client</p>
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
        </div>

        <div className="rounded-lg border border-border p-4">
          <p className="mb-3 font-semibold text-foreground">
            Provisioned Settings
          </p>
          <SummaryRow
            label="Server"
            value={summary.server?.name ?? summary.previewServerName}
          />
          <SummaryRow label="Provider" value={providerDetails.name} />
          <SummaryRow label="Region" value={provisionedLocation} />
          <SummaryRow label="Build" value={summary.build.name} />
          <SummaryRow label="Hostname" value={hostname} />
          <SummaryRow label="IPv4" value={publicIp} strong />
          <SummaryRow label="IPv6" value={publicIpv6} />
          {summary.providerId === 'contabo' ? (
            <SummaryRow
              label="Term"
              value={`${termMonths} month${termMonths === 1 ? '' : 's'} prepaid`}
            />
          ) : null}
          <SummaryRow label="SSH" value="Provision user, key-only login" />
          <SummaryRow label="DNS" value="Dedicated ns1/ns2 records" />
        </div>
      </div>

      {warnings.length > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Provisioning warnings</p>
          <div className="mt-2 space-y-1">
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        </div>
      ) : null}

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

      <div className="flex flex-wrap justify-end gap-3">
        {summary.server ? (
          <Link
            href={`/dashboard/servers/${summary.server.id}`}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            View server
          </Link>
        ) : null}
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
  const [contaboPeriod, setContaboPeriod] = useState<ContaboContractPeriod>(1)
  const [acknowledgeContaboPurchase, setAcknowledgeContaboPurchase] =
    useState(false)
  const [trackedJobId, setTrackedJobId] = useState<string | null>(null)
  const [trackedServerId, setTrackedServerId] = useState<string | undefined>()
  const readinessServerIdRef = useRef<string | null>(null)
  const [launchSummary, setLaunchSummary] =
    useState<ProviderLaunchSummary | null>(null)
  const [verification, setVerification] = useState<VerificationState>({
    status: 'idle',
  })
  const { data: clients } = useClients()
  const provisionMailServer = useProvisionMailServer()
  const testProvisioning = useTestServerProvisioning()
  const { data: trackedJob } = useProvisioningJob(trackedJobId ?? undefined)
  const effectiveTrackedServerId =
    trackedServerId ?? trackedJob?.serverId ?? launchSummary?.server?.id
  const { data: trackedServer } = useServer(effectiveTrackedServerId)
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
    !provisionMailServer.isPending &&
    !launchSummary

  const visibleLaunchSummary = useMemo(() => {
    if (!launchSummary) return null

    return {
      ...launchSummary,
      job: trackedJob ?? launchSummary.job,
      ...(trackedServer ? { server: trackedServer } : {}),
    }
  }, [launchSummary, trackedJob, trackedServer])

  const resetLaunchState = useCallback(() => {
    setSelectedBuildId(getDefaultServerLaunchBuild(providerId).id)
    setSelectedClientId(clientId ?? '')
    setServerName('')
    setNameserverLabel('')
    setContaboPeriod(1)
    setAcknowledgeContaboPurchase(false)
    setTrackedJobId(null)
    setTrackedServerId(undefined)
    readinessServerIdRef.current = null
    setLaunchSummary(null)
    setVerification({ status: 'idle' })
  }, [clientId, providerId])

  const handleClose = () => {
    resetLaunchState()
    onClose()
  }

  const verifyServerReadiness = useCallback(
    async (serverId: string) => {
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
    },
    [testProvisioning],
  )

  const visibleVerification: VerificationState =
    visibleLaunchSummary?.job.status === 'failed' &&
    verification.status !== 'failed'
      ? {
          status: 'idle',
          error:
            visibleLaunchSummary.job.errorMessage ||
            'Provider provisioning failed before readiness checks could run',
        }
      : verification

  useEffect(() => {
    if (
      !effectiveTrackedServerId ||
      readinessServerIdRef.current === effectiveTrackedServerId
    ) {
      return
    }

    const serverIsReadyForVerification =
      trackedJob?.status === 'completed' ||
      visibleLaunchSummary?.server?.id === effectiveTrackedServerId

    if (!serverIsReadyForVerification) return

    readinessServerIdRef.current = effectiveTrackedServerId
    window.setTimeout(() => {
      void verifyServerReadiness(effectiveTrackedServerId)
    }, 0)
  }, [
    effectiveTrackedServerId,
    trackedJob?.status,
    verification.status,
    verifyServerReadiness,
    visibleLaunchSummary?.server?.id,
  ])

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
    setTrackedJobId(null)
    setTrackedServerId(undefined)
    readinessServerIdRef.current = null
    setVerification({ status: 'idle' })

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

      const nextSummary: ProviderLaunchSummary = {
        providerId,
        job: result.job,
        build: selectedBuild,
        previewServerName,
        previewHostname,
        previewNameservers,
        ...(isContabo ? { contaboPeriod } : {}),
      }

      setTrackedJobId(result.job.id)

      if ('queued' in result && result.queued) {
        setLaunchSummary(nextSummary)
        toast.success(`${providerDetails.menuLabel} launch queued`, {
          id: toastId,
        })
        return
      }

      if ('server' in result) {
        setLaunchSummary({ ...nextSummary, server: result.server })
        setTrackedServerId(result.server.id)
        toast.success(`${result.server.hostname} launched`, { id: toastId })
      }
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
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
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
            onClick={handleClose}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto p-5">
          {visibleLaunchSummary ? (
            <ProviderProvisioningSummary
              summary={visibleLaunchSummary}
              providerDetails={providerDetails}
              verification={visibleVerification}
              onReset={resetLaunchState}
            />
          ) : (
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
                      label={
                        isContabo ? 'Porkbun glue optional' : 'Porkbun glue'
                      }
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
                            post-purchase failure so it can be reinstalled
                            rather than bought again.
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
          )}
        </div>

        {!visibleLaunchSummary ? (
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
        ) : null}
      </div>
    </div>
  )
}
