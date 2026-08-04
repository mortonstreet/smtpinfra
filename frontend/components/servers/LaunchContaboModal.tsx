'use client'

import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Globe2,
  KeyRound,
  Server,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useClients } from '@/hooks/api/useSettings'
import {
  CONTABO_CONTRACT_PERIODS,
  CONTABO_MAIL_SERVER_PRODUCTS,
  CONTABO_PRODUCT_DETAILS,
  CONTABO_REGIONS,
  CONTABO_REGION_DETAILS,
  type ContaboContractPeriod,
  type ContaboMailServerProduct,
  type ContaboRegion,
} from '@shared/types'
import {
  useProvisionContaboMailServer,
  useProvisioningJobs,
  type ProvisioningJob,
} from '@/hooks/api/useInfrastructure'
import { ProgressStage } from '@/components/servers/ProgressStage'
import { cn } from '@/lib/utils'

interface LaunchContaboModalProps {
  isOpen: boolean
  onClose: () => void
  clientId?: string
}

/**
 * Steps mirror the `currentStep` values written by the provisioning worker in
 * infrastructure.service.ts. The Contabo flow is asynchronous, so this modal
 * polls the provisioning job rather than waiting on the launch request.
 */
const JOB_STAGES = [
  {
    id: 'queued',
    label: 'Queued',
    detail: 'Waiting for the provisioning worker to pick up the job.',
  },
  {
    id: 'preflight',
    label: 'Preflight checks',
    detail: 'Verifying credentials, SSH secrets, DNS targets, and hostname.',
  },
  {
    id: 'creating_contabo_instance',
    label: 'Instance purchase',
    detail: 'Buying the instance and submitting the mail-stack cloud-init.',
  },
  {
    id: 'waiting_for_instance',
    label: 'Waiting for boot',
    detail: 'Contabo orders can sit in provisioning for several minutes.',
  },
  {
    id: 'configuring_rdns',
    label: 'Reverse DNS',
    detail: 'Pointing PTR records at the generated hostname.',
  },
  {
    id: 'configuring_nameservers',
    label: 'Registrar glue',
    detail: 'Creating glue records for the dedicated nameservers.',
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

type FormState = {
  clientId: string
  serverName: string
  nameserverLabel: string
  productId: ContaboMailServerProduct
  region: ContaboRegion
  period: ContaboContractPeriod
  sshKeyIds: string
  provisionNameservers: boolean
  acknowledgePurchase: boolean
}

const initialForm = (clientId?: string): FormState => ({
  clientId: clientId ?? '',
  serverName: '',
  nameserverLabel: '',
  productId: 'V153',
  region: 'US-east',
  period: 1,
  sshKeyIds: '',
  provisionNameservers: false,
  acknowledgePurchase: false,
})

export default function LaunchContaboModal({
  isOpen,
  onClose,
  clientId,
}: LaunchContaboModalProps) {
  const [form, setForm] = useState<FormState>(() => initialForm(clientId))
  const [activeJobId, setActiveJobId] = useState<string | null>(null)

  const { data: clients } = useClients()
  const provision = useProvisionContaboMailServer()

  // Poll while a job is in flight — the worker, not this request, does the work.
  const { data: jobsData } = useProvisioningJobs(
    activeJobId ? { limit: 20 } : undefined,
  )

  const activeJob: ProvisioningJob | undefined = useMemo(() => {
    if (!activeJobId) return undefined
    const jobs = (jobsData as { jobs?: ProvisioningJob[] } | undefined)?.jobs
    return jobs?.find((job) => job.id === activeJobId)
  }, [activeJobId, jobsData])

  const currentStep = activeJob?.currentStep ?? (activeJobId ? 'queued' : null)
  const isRunning = Boolean(activeJobId) && activeJob?.status !== 'completed' &&
    activeJob?.status !== 'failed'
  const jobResult = isRecord(activeJob?.result) ? activeJob.result : {}
  const warnings = Array.isArray(jobResult.warnings)
    ? (jobResult.warnings as string[])
    : []

  if (!isOpen) return null

  const selectedProduct = CONTABO_PRODUCT_DETAILS[form.productId]

  const handleClose = () => {
    setForm(initialForm(clientId))
    setActiveJobId(null)
    onClose()
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()

    if (!form.clientId) {
      toast.error('Select a client first')
      return
    }
    if (!form.acknowledgePurchase) {
      toast.error('Confirm the purchase terms before launching')
      return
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
        provisionNameservers: form.provisionNameservers,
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

  const jobIndex = JOB_STAGES.findIndex((stage) => stage.id === currentStep)
  const resolvedIndex = jobIndex >= 0 ? jobIndex : 0

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card shadow-lg">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-3">
            <Server className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold text-foreground">
              Launch Contabo mail server
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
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
              </div>

              {typeof jobResult.instanceStatus === 'string' ? (
                <p className="text-xs text-muted-foreground">
                  Contabo instance status:{' '}
                  <span className="font-mono">
                    {String(jobResult.instanceStatus)}
                  </span>
                </p>
              ) : null}

              {activeJob?.status === 'failed' ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                  <p className="font-semibold">Provisioning failed</p>
                  <p className="mt-1">{activeJob.errorMessage}</p>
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
                        {String(jobResult.hostname ?? '')} is in server
                        inventory with its IPs and mail provisioning settings.
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  {isRunning ? 'Run in background' : 'Close'}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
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

              <div className="grid gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-foreground">
                    Client
                  </span>
                  <select
                    value={form.clientId}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        clientId: event.target.value,
                      }))
                    }
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                    required
                  >
                    <option value="">Select a client</option>
                    {(clients ?? []).map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-foreground">
                    Server name (optional)
                  </span>
                  <input
                    type="text"
                    value={form.serverName}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        serverName: event.target.value,
                      }))
                    }
                    placeholder="Defaults to the generated hostname"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-foreground">
                    Product
                  </span>
                  <select
                    value={form.productId}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        productId: event.target
                          .value as ContaboMailServerProduct,
                      }))
                    }
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  >
                    {CONTABO_MAIL_SERVER_PRODUCTS.map((productId) => (
                      <option key={productId} value={productId}>
                        {CONTABO_PRODUCT_DETAILS[productId].name}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {selectedProduct.specs}
                  </span>
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-foreground">
                    <Globe2 className="mr-1 inline h-3 w-3" />
                    Region
                  </span>
                  <select
                    value={form.region}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        region: event.target.value as ContaboRegion,
                      }))
                    }
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  >
                    {CONTABO_REGIONS.map((region) => (
                      <option key={region} value={region}>
                        {CONTABO_REGION_DETAILS[region].name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-foreground">
                    Contract term
                  </span>
                  <select
                    value={form.period}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        period: Number(
                          event.target.value,
                        ) as ContaboContractPeriod,
                      }))
                    }
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  >
                    {CONTABO_CONTRACT_PERIODS.map((period) => (
                      <option key={period} value={period}>
                        {period} month{period === 1 ? '' : 's'}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    Longer terms have a lower monthly rate but a larger
                    non-refundable commitment.
                  </span>
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-foreground">
                    <KeyRound className="mr-1 inline h-3 w-3" />
                    SSH secret IDs
                  </span>
                  <input
                    type="text"
                    value={form.sshKeyIds}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        sshKeyIds: event.target.value,
                      }))
                    }
                    placeholder="Comma separated, or leave blank for env default"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.provisionNameservers}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      provisionNameservers: event.target.checked,
                    }))
                  }
                  className="mt-0.5"
                />
                <span className="text-foreground">
                  Provision dedicated nameservers
                  <span className="block text-xs text-muted-foreground">
                    Requires an active Porkbun provider for registrar glue.
                  </span>
                </span>
              </label>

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
                    setForm((prev) => ({
                      ...prev,
                      acknowledgePurchase: event.target.checked,
                    }))
                  }
                  className="mt-0.5"
                  required
                />
                <span className="text-foreground">
                  I understand this immediately purchases a {form.period}-month
                  prepaid Contabo instance and is not refundable.
                </span>
              </label>

              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={provision.isPending || !form.acknowledgePurchase}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {provision.isPending
                    ? 'Queueing…'
                    : `Purchase and launch (${form.period} mo)`}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
