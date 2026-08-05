'use client'

import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Clock,
  Cpu,
  Globe2,
  HardDrive,
  KeyRound,
  MapPin,
  RefreshCw,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useClients } from '@/hooks/api/useSettings'
import {
  buildDedicatedMailServerNameserverHosts,
  CONTABO_CONTRACT_PERIODS,
  CONTABO_MAIL_SERVER_PRODUCTS,
  CONTABO_PRICING_NOTE,
  CONTABO_PRODUCT_DETAILS,
  CONTABO_REGIONS,
  CONTABO_REGION_DETAILS,
  type ContaboContractPeriod,
  type ContaboMailServerProduct,
  type ContaboRegion,
} from '@shared/types'
import {
  useInfrastructureProviders,
  useProvisionContaboMailServer,
  useReinstallContaboMailServer,
  useProvisioningJobs,
  type ProvisioningJob,
} from '@/hooks/api/useInfrastructure'
import {
  useTestServerProvisioning,
  type ServerProvisioningResult,
} from '@/hooks/api/useServers'
import {
  Field,
  OptionCard,
  ProgressStage,
  StatusPill,
  SummaryRow,
  type StatusPillState,
} from '@/components/servers/LaunchPrimitives'
import { cn } from '@/lib/utils'
import { env } from '@/lib/config'

interface LaunchContaboModalProps {
  isOpen: boolean
  onClose: () => void
  clientId?: string
}

type FormState = {
  clientId: string
  serverName: string
  nameserverLabel: string
  productId: ContaboMailServerProduct
  region: ContaboRegion
  period: ContaboContractPeriod
  sshKeyIds: string
  acknowledgePurchase: boolean
}

// Approximation of Contabo's brand green, mirroring how the Hetzner modal
// accents with HETZNER_RED.
const CONTABO_GREEN = '#0a9d4f'
// Must track the backend's PLATFORM_DNS_ZONE; hardcoding it made the
// previewed hostname wrong on any deployment not using smtpinfra.com.
const PLATFORM_ZONE = env.PLATFORM_DNS_ZONE

const REQUIRED_SERVICES = [
  'Postfix',
  'Dovecot',
  'PowerDNS',
  'OpenDKIM',
  'OpenDMARC',
  'Rspamd',
  'Fail2ban',
]

const FIREWALL_RULES = [
  'SSH 22/tcp',
  'SMTP 25, 465, 587/tcp',
  'DNS 53/tcp and 53/udp',
  'HTTPS 443/tcp',
  'IMAP 993/tcp',
]

/**
 * Mirrors the `currentStep` values written by the provisioning worker. Contabo
 * provisioning is asynchronous, so this modal polls the job rather than waiting
 * on the launch request the way the Hetzner flow does.
 */
const JOB_STAGES = [
  {
    id: 'preflight',
    label: 'Preflight checks',
    detail: 'Verifying credentials, SSH secrets, DNS targets, and hostname.',
  },
  {
    id: 'creating_contabo_instance',
    label: 'Contabo instance purchase',
    detail: 'Buying the instance and submitting the mail-stack cloud-init.',
  },
  {
    id: 'waiting_for_instance',
    label: 'Waiting for boot',
    detail: 'Contabo orders can sit in provisioning for several minutes.',
  },
  {
    id: 'configuring_rdns',
    label: 'IPv4 and IPv6 PTR',
    detail: 'Setting reverse DNS to the generated hostname.',
  },
  {
    // Named for the glue records, but glue is the lesser half. The Cloudflare
    // A/AAAA written here are what make the hostname resolve on the internet at
    // all; glue only registers the nameserver names at the registry, and is
    // non-fatal. Labelling this "Porkbun glue records" hid the load-bearing part.
    id: 'configuring_nameservers',
    label: 'Public DNS records',
    detail:
      'Publishing hostname and nameserver A/AAAA to Cloudflare, plus registrar glue.',
  },
  {
    id: 'publishing_platform_dns',
    label: 'PowerDNS records',
    detail: 'Publishing the same records to the platform PowerDNS targets.',
  },
  {
    id: 'creating_server_inventory',
    label: 'Server dashboard',
    detail: 'Saving IPs, SSH settings, and nameservers.',
  },
] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const slugifyLabel = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

const initialForm = (clientId?: string): FormState => ({
  clientId: clientId ?? '',
  serverName: '',
  nameserverLabel: '',
  productId: 'V153',
  region: 'US-east',
  period: 1,
  sshKeyIds: '',
  acknowledgePurchase: false,
})

export default function LaunchContaboModal({
  isOpen,
  onClose,
  clientId,
}: LaunchContaboModalProps) {
  const [form, setForm] = useState<FormState>(() => initialForm(clientId))
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const [verification, setVerification] = useState<{
    status: 'idle' | 'running' | 'done'
    result?: ServerProvisioningResult
    error?: string
  }>({ status: 'idle' })

  const { data: clients } = useClients()
  const { data: providers, isLoading: providersLoading } =
    useInfrastructureProviders()
  const provision = useProvisionContaboMailServer()
  const reinstall = useReinstallContaboMailServer()
  const testProvisioning = useTestServerProvisioning()

  // Poll while a job is in flight — the worker, not this request, does the work.
  // Note both hooks unwrap to plain arrays, not { providers } / { jobs }.
  // Polling is requested explicitly rather than via a `status: 'running'`
  // filter, because that filter stops returning the job the instant it
  // completes, which would hide the terminal state.
  const { data: jobs } = useProvisioningJobs(
    { limit: 10 },
    { pollMs: activeJobId ? 1500 : false },
  )

  const setFormValue = <K extends keyof FormState>(
    key: K,
    value: FormState[K],
  ) => setForm((prev) => ({ ...prev, [key]: value }))

  const provider = useMemo(
    () =>
      providers?.find((item) => item.provider === 'contabo' && item.isActive) ??
      providers?.find((item) => item.provider === 'contabo'),
    [providers],
  )
  // Matches the Hetzner modal's gating: an active provider row is not enough,
  // it has to actually carry a key.
  const providerReady = Boolean(provider?.isActive && provider?.hasApiKey)

  const cloudflareProvider = useMemo(
    () => providers?.find((item) => item.provider === 'cloudflare'),
    [providers],
  )
  const porkbunProvider = useMemo(
    () => providers?.find((item) => item.provider === 'porkbun'),
    [providers],
  )
  const cloudflareReady = Boolean(
    cloudflareProvider?.isActive && cloudflareProvider?.hasApiKey,
  )
  const porkbunReady = Boolean(
    porkbunProvider?.isActive && porkbunProvider?.hasApiKey,
  )

  const pillState = (ready: boolean): StatusPillState =>
    providersLoading ? 'loading' : ready ? 'ready' : 'missing'

  const activeJob: ProvisioningJob | undefined = useMemo(() => {
    if (!activeJobId) return undefined
    return jobs?.find((job) => job.id === activeJobId)
  }, [activeJobId, jobs])

  const selectedClient = useMemo(
    () =>
      (clients ?? []).find(
        (c: { id: string }) => c.id === form.clientId,
      ) as { name?: string; slug?: string; serverCount?: number } | undefined,
    [clients, form.clientId],
  )

  const selectedProduct = CONTABO_PRODUCT_DETAILS[form.productId]
  const selectedRegion = CONTABO_REGION_DETAILS[form.region]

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
  const previewServerName =
    form.serverName.trim() || selectedClient?.name || previewHostLabel

  const currentStep = activeJob?.currentStep ?? (activeJobId ? 'preflight' : null)
  const jobIndex = JOB_STAGES.findIndex((stage) => stage.id === currentStep)
  const resolvedIndex = jobIndex >= 0 ? jobIndex : 0
  const jobResult = isRecord(activeJob?.result) ? activeJob.result : {}
  const warnings = Array.isArray(jobResult.warnings)
    ? (jobResult.warnings as string[])
    : []
  // Present only when the failure happened after the instance was purchased.
  const purchasedInstanceId =
    typeof jobResult.contaboInstanceId === 'number'
      ? jobResult.contaboInstanceId
      : null

  const isRunning =
    Boolean(activeJobId) &&
    activeJob?.status !== 'completed' &&
    activeJob?.status !== 'failed'

  if (!isOpen) return null

  const handleClose = () => {
    setForm(initialForm(clientId))
    setActiveJobId(null)
    setVerification({ status: 'idle' })
    onClose()
  }

  /**
   * Runs the same provider-agnostic post-launch checks the Hetzner flow uses:
   * SSH handoff, sudo, mailbox helper scripts, mail stack health, PowerDNS and
   * reverse DNS. On Contabo the reverse DNS check is the one that catches the
   * manual PTR step being skipped.
   */
  const handleVerify = async () => {
    const serverId = activeJob?.serverId
    if (!serverId) return
    setVerification({ status: 'running' })
    try {
      const result = await testProvisioning.mutateAsync(serverId)
      setVerification({ status: 'done', result })
    } catch (error) {
      setVerification({
        status: 'done',
        error:
          error instanceof Error ? error.message : 'Verification failed to run',
      })
    }
  }

  const handleReinstall = async () => {
    if (!activeJobId) return
    try {
      const result = await reinstall.mutateAsync({
        jobId: activeJobId,
        acknowledgeDataLoss: true,
      })
      // Follow the new job so the stage tracker keeps updating.
      setActiveJobId(result.job.id)
      toast.success(
        `Reinstalling instance ${result.instanceId} — no new charge`,
      )
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to start the reinstall',
      )
    }
  }

  const handleSubmit = async () => {
    if (!form.clientId) return toast.error('Select a client first')
    if (!form.acknowledgePurchase) {
      return toast.error('Confirm the purchase terms before launching')
    }

    const sshKeyIds = form.sshKeyIds
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)

    try {
      const result = await provision.mutateAsync({
        clientId: form.clientId,
        name: form.serverName || undefined,
        nameserverLabel: form.nameserverLabel || undefined,
        productId: form.productId,
        region: form.region,
        period: form.period,
        sshKeyIds,
        // Always on, matching LaunchHetznerModal, which hardcodes this and
        // offers no toggle. There is no useful launch without it: skipping it
        // writes no public DNS records, so the hostname never resolves, the TLS
        // certificate cannot be issued and mail from the box is rejected. It
        // was a checkbox defaulting to OFF, which made the broken configuration
        // the default one.
        provisionNameservers: true,
        acknowledgePurchase: true,
      })
      setActiveJobId(result.job.id)
      toast.success('Launch queued — the instance is being purchased')
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to queue the launch',
      )
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-3">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-md"
              style={{ backgroundColor: CONTABO_GREEN }}
            >
              <Server className="h-5 w-5 text-white" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                Launch Contabo
              </h2>
              <p className="text-sm text-muted-foreground">
                One dedicated mail server per client, purchased on a prepaid
                Contabo contract.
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
          {activeJobId ? (
            <div className="space-y-4">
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
                        activeJob?.status === 'failed' && index === resolvedIndex
                          ? 'failed'
                          : activeJob?.status === 'completed' ||
                              index < resolvedIndex
                            ? 'done'
                            : index === resolvedIndex
                              ? 'active'
                              : 'waiting'
                      }
                    />
                  ))}
                </div>
                {typeof jobResult.instanceStatus === 'string' ? (
                  <p className="text-xs text-muted-foreground">
                    Contabo instance status:{' '}
                    <span className="font-mono">
                      {String(jobResult.instanceStatus)}
                    </span>
                  </p>
                ) : null}
              </div>

              {activeJob?.status === 'failed' ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                  <p className="font-semibold">Provisioning failed</p>
                  <p className="mt-1">{activeJob.errorMessage}</p>

                  {/*
                    If the instance was already bought, retrying must reinstall
                    it rather than launch again — a second launch is a second
                    non-refundable charge.
                  */}
                  {purchasedInstanceId ? (
                    <div className="mt-3 rounded-md border border-border bg-card p-3 text-foreground">
                      <p className="text-sm font-medium">
                        Instance {purchasedInstanceId} is already paid for
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Reinstalling reuses it at no extra cost and re-runs
                        provisioning from the start. It erases everything on the
                        instance. Launching again would be charged again.
                      </p>
                      <button
                        type="button"
                        onClick={handleReinstall}
                        disabled={reinstall.isPending}
                        className="mt-3 inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                        style={{ backgroundColor: CONTABO_GREEN }}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {reinstall.isPending
                          ? 'Reinstalling…'
                          : 'Reinstall and retry (free)'}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {warnings.length > 0 ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                  <p className="font-semibold">Completed with warnings</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {activeJob?.status === 'completed' ? (
                <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">
                  <div className="flex items-start gap-3">
                    <Check className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">Contabo server launched</p>
                      <p className="mt-1">
                        {String(jobResult.hostname ?? previewHostname)} is in
                        server inventory with its dedicated IPs and mail
                        provisioning settings.
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {/*
                A completed job means the server was created, not that it works.
                These checks run over SSH against the live box, and include a
                real reverse DNS lookup — the only thing that catches Contabo's
                manual PTR step being skipped.
              */}
              {activeJob?.status === 'completed' && activeJob.serverId ? (
                <div className="space-y-3 rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-foreground">
                        Verify the server
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Checks SSH, sudo, mailbox scripts, the mail stack,
                        PowerDNS and reverse DNS on the live server.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleVerify}
                      disabled={verification.status === 'running'}
                      className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {verification.status === 'running'
                        ? 'Checking…'
                        : 'Run checks'}
                    </button>
                  </div>

                  {verification.error ? (
                    <p className="text-sm text-destructive">
                      {verification.error}
                    </p>
                  ) : null}

                  {verification.result ? (
                    <div className="space-y-2">
                      {verification.result.steps.map((step) => (
                        <div
                          key={step.step}
                          className={cn(
                            'rounded-md border px-3 py-2 text-sm',
                            step.success
                              ? 'border-green-200 bg-green-50 text-green-900'
                              : 'border-destructive/30 bg-destructive/5 text-destructive',
                          )}
                        >
                          <span className="font-medium">
                            {step.step.replace(/_/g, ' ')}
                          </span>
                          <span className="ml-2 text-xs">
                            {step.success ? step.detail : step.error}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  {isRunning ? 'Run in background' : 'Close'}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
              <div className="space-y-5">
                {/*
                  Credential pre-checks, mirroring the Hetzner modal — but with
                  the weighting corrected for what each one actually does.

                  Cloudflare is what publishes the public A/AAAA, so without it
                  the hostname never resolves; Hetzner labels it merely
                  "optional", which understates it. Porkbun only writes registrar
                  glue, which is skipped with a note when absent and does not
                  affect resolution here, so it is genuinely optional — Hetzner
                  blocks submission on it, which overstates it.

                  These are advisory. The authoritative check is the backend
                  preflight, which runs again inside the worker before spending
                  anything.
                */}
                <div className="rounded-lg border border-border p-4">
                  <div className="flex flex-wrap gap-2">
                    <StatusPill
                      state={pillState(providerReady)}
                      label="Contabo API"
                    />
                    <StatusPill
                      state={pillState(cloudflareReady)}
                      label="Cloudflare public DNS"
                    />
                    <StatusPill
                      state={pillState(porkbunReady)}
                      label="Porkbun glue"
                      optional
                    />
                  </div>
                  {!providersLoading && !providerReady && (
                    <p className="mt-3 text-xs text-amber-800">
                      Contabo credentials are missing or inactive. Add them in
                      Settings — the launch will fail preflight without them.
                    </p>
                  )}
                  {!providersLoading && providerReady && !cloudflareReady && (
                    <p className="mt-3 text-xs text-amber-800">
                      Without Cloudflare, no public DNS records are written:{' '}
                      <strong>{previewHostname} will not resolve</strong>, its
                      TLS certificate cannot be issued and mail from it will be
                      rejected. The instance is still bought and billed.
                    </p>
                  )}
                  {!providersLoading && !porkbunReady && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Porkbun is optional. Registrar glue is skipped with a note;
                      delegation still resolves because the nameservers live in
                      the platform zone.
                    </p>
                  )}
                </div>

                {/*
                  The purchase warning is a hard gate, not decoration: unlike
                  Hetzner's hourly billing, this charge cannot be undone.
                */}
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-2">
                      <p className="font-semibold">
                        This purchases a paid Contabo instance
                      </p>
                      <ul className="list-disc space-y-1 pl-5">
                        <li>
                          Billed as a prepaid{' '}
                          <strong>{form.period}-month contract</strong>, plus any
                          one-time setup fee Contabo charges at checkout.
                        </li>
                        <li>
                          Cancelling stops billing only at the{' '}
                          <strong>end of the term</strong> — there is no refund.
                        </li>
                        <li>
                          If provisioning fails after purchase, the instance is
                          kept and can be reinstalled for free. Do not re-launch,
                          that would be charged again.
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>

                <Field label="Client">
                  <select
                    value={form.clientId}
                    onChange={(event) =>
                      setFormValue('clientId', event.target.value)
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                  >
                    <option value="">Select a client</option>
                    {(clients ?? []).map((client: { id: string; name: string }) => (
                      <option key={client.id} value={client.id}>
                        {client.name}
                      </option>
                    ))}
                  </select>
                </Field>

                <div className="grid gap-4 md:grid-cols-2">
                  <Field
                    label="Server name"
                    description="Optional. Defaults to the generated hostname."
                  >
                    <input
                      value={form.serverName}
                      onChange={(event) =>
                        setFormValue('serverName', event.target.value)
                      }
                      placeholder={previewHostLabel}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                    />
                  </Field>
                  <Field
                    label="Nameserver label"
                    description="Optional. Defaults to the client slug."
                  >
                    <input
                      value={form.nameserverLabel}
                      onChange={(event) =>
                        setFormValue('nameserverLabel', event.target.value)
                      }
                      placeholder="acme"
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                    />
                  </Field>
                </div>

                <Field
                  label="Product"
                  description="Contabo exposes no product catalogue, so an invalid product is only rejected by the purchase call itself (which costs nothing)."
                >
                  <div className="grid gap-3 md:grid-cols-2">
                    {CONTABO_MAIL_SERVER_PRODUCTS.map((productId) => {
                      const option = CONTABO_PRODUCT_DETAILS[productId]
                      const selected = form.productId === productId
                      return (
                        <OptionCard
                          key={productId}
                          selected={selected}
                          accent={CONTABO_GREEN}
                          onClick={() => setFormValue('productId', productId)}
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
                                style={{ color: CONTABO_GREEN }}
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
                              <p className="text-xs text-muted-foreground">
                                RAM
                              </p>
                            </div>
                            <div>
                              <p className="font-semibold text-foreground">
                                {option.disk}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {option.diskLabel}
                              </p>
                            </div>
                            <div>
                              <p
                                className="font-semibold"
                                style={{ color: CONTABO_GREEN }}
                              >
                                {option.priceLabel}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Server
                              </p>
                            </div>
                          </div>
                          {!option.specsVerified && (
                            <p className="mt-3 text-xs text-muted-foreground">
                              Specs from Contabo’s marketing pages; no instance
                              of this product has been inspected.
                            </p>
                          )}
                        </OptionCard>
                      )
                    })}
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    {CONTABO_PRICING_NOTE}
                  </p>
                </Field>

                <Field
                  label="Region"
                  description="Pick the Contabo region closest to the client's recipients."
                >
                  <div className="grid gap-3 md:grid-cols-2">
                    {CONTABO_REGIONS.map((regionId) => {
                      const region = CONTABO_REGION_DETAILS[regionId]
                      const selected = form.region === regionId
                      return (
                        <OptionCard
                          key={regionId}
                          selected={selected}
                          accent={CONTABO_GREEN}
                          onClick={() => setFormValue('region', regionId)}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="font-semibold text-foreground">
                                {region.name}
                              </p>
                              <p className="mt-1 text-sm text-muted-foreground">
                                {region.code}
                              </p>
                            </div>
                            {selected ? (
                              <Check
                                className="h-4 w-4 shrink-0"
                                style={{ color: CONTABO_GREEN }}
                              />
                            ) : null}
                          </div>
                          <p className="mt-3 text-xs text-muted-foreground">
                            {region.region}
                          </p>
                        </OptionCard>
                      )
                    })}
                  </div>
                </Field>

                <Field
                  label="Contract term"
                  description="Longer terms have a lower monthly rate but a larger non-refundable commitment."
                >
                  <div className="grid gap-3 sm:grid-cols-4">
                    {CONTABO_CONTRACT_PERIODS.map((period) => {
                      const selected = form.period === period
                      return (
                        <OptionCard
                          key={period}
                          selected={selected}
                          accent={CONTABO_GREEN}
                          onClick={() => setFormValue('period', period)}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-foreground">
                              {period} month{period === 1 ? '' : 's'}
                            </p>
                            {selected ? (
                              <Check
                                className="h-4 w-4 shrink-0"
                                style={{ color: CONTABO_GREEN }}
                              />
                            ) : null}
                          </div>
                          <p className="mt-2 text-xs text-muted-foreground">
                            {period === 1
                              ? 'Smallest commitment'
                              : 'Lower monthly rate'}
                          </p>
                        </OptionCard>
                      )
                    })}
                  </div>
                </Field>

                <Field
                  label="SSH secret IDs"
                  description="Optional. Leave blank to use CONTABO_DEFAULT_SSH_KEY_IDS from env."
                >
                  <input
                    value={form.sshKeyIds}
                    onChange={(event) =>
                      setFormValue('sshKeyIds', event.target.value)
                    }
                    placeholder="1, 2"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
                  />
                </Field>

                <div className="rounded-lg border border-border p-4">
                  <p className="mb-3 font-semibold text-foreground">
                    Locked Provisioning
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {[
                      selectedRegion.name,
                      'Ubuntu 24.04',
                      'IPv4 and IPv6 enabled',
                      'Key-only SSH',
                      'ufw host firewall',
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

                <label
                  className={cn(
                    'flex items-start gap-2 rounded-lg border p-3 text-sm',
                    form.acknowledgePurchase
                      ? 'border-border'
                      : 'border-amber-300 bg-amber-50/50',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={form.acknowledgePurchase}
                    onChange={(event) =>
                      setFormValue('acknowledgePurchase', event.target.checked)
                    }
                    className="mt-0.5"
                  />
                  <span className="text-foreground">
                    I understand this immediately purchases a {form.period}-month
                    prepaid Contabo instance and is not refundable.
                  </span>
                </label>
              </div>

              <aside className="space-y-4">
                <div className="rounded-lg border border-border p-4">
                  <p className="mb-3 font-semibold text-foreground">Preview</p>
                  <SummaryRow label="Name" value={previewServerName} />
                  <SummaryRow label="Product" value={selectedProduct.name} />
                  <SummaryRow label="Region" value={selectedRegion.name} />
                  <SummaryRow label="Hostname" value={previewHostname} />
                  <SummaryRow label="IPv4" value="Dedicated" />
                  <SummaryRow label="IPv6" value="If assigned" />
                  <SummaryRow
                    label="Term"
                    value={`${form.period} month${form.period === 1 ? '' : 's'} prepaid`}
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

        {!activeJobId && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {selectedRegion.code}
              </span>
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3.5 w-3.5" />
                {selectedProduct.name}
              </span>
              <span className="inline-flex items-center gap-1">
                <HardDrive className="h-3.5 w-3.5" />
                IPv4 + IPv6
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                {form.period} mo prepaid
              </span>
              <span className="inline-flex items-center gap-1">
                <KeyRound className="h-3.5 w-3.5" />
                {providersLoading
                  ? 'Checking provider…'
                  : providerReady
                    ? 'Contabo ready'
                    : 'Contabo not configured'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={
                providersLoading ||
                // Blocks on Contabo only. Cloudflare and Porkbun are warned
                // about above rather than gated: a launch without Cloudflare is
                // a bad idea but a legitimate choice when DNS is handled
                // elsewhere, and Porkbun genuinely does not matter here.
                !providerReady ||
                provision.isPending ||
                !form.clientId ||
                !form.acknowledgePurchase
              }
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              style={{ backgroundColor: CONTABO_GREEN }}
            >
              <Server className="h-4 w-4" />
              {provision.isPending
                ? 'Launching...'
                : `Purchase and launch (${form.period} mo)`}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
