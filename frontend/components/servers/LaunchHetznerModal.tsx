'use client'

import { useMemo, useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  AlertCircle,
  Check,
  Cloud,
  Cpu,
  Globe2,
  HardDrive,
  ImageIcon,
  KeyRound,
  Layers,
  LockKeyhole,
  Network,
  Server,
  ShieldCheck,
  Tags,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useClients } from '@/hooks/api/useSettings'
import {
  useInfrastructureProviders,
  useProvisionHetznerMailServer,
} from '@/hooks/api/useInfrastructure'
import { cn } from '@/lib/utils'

type BudgetTier = 'usd_5' | 'usd_6'
type WizardStep =
  | 'type'
  | 'location'
  | 'image'
  | 'networking'
  | 'ssh'
  | 'firewall'
  | 'nameservers'
  | 'advanced'
  | 'review'
type ImageTab = 'os' | 'apps'

interface LaunchHetznerModalProps {
  isOpen: boolean
  onClose: () => void
  clientId?: string
}

type ServerTypeOption = {
  id: string
  name: string
  category: 'Cost-Optimized' | 'Regular Performance' | 'General Purpose'
  architecture: string
  vcpu: string
  ram: string
  disk: string
  traffic: string
  priceLabel: string
  monthlyPrice?: number
  budgetTiers: BudgetTier[]
  badges: string[]
}

type LocationOption = {
  id: string
  city: string
  region: string
  badge: string
  extra?: string
  disabled?: boolean
}

type ImageOption = {
  id: string
  name: string
  version: string
  accent: string
  supported: boolean
}

type WizardForm = {
  clientId: string
  name: string
  hostname: string
  budgetTier: BudgetTier
  serverType: string
  location: string
  image: string
  imageTab: ImageTab
  sshKeyIds: string
  firewallId: string
  publicIpv4: boolean
  publicIpv6: boolean
  privateNetwork: boolean
  provisionNameservers: boolean
  backups: boolean
  startAfterCreate: boolean
  managedLabels: boolean
}

const HETZNER_RED = '#d50c2d'
const IPV4_PRICE = 0.6

const STEPS: Array<{
  id: WizardStep
  label: string
  icon: typeof Server
}> = [
  { id: 'type', label: 'Type', icon: Server },
  { id: 'location', label: 'Location', icon: Globe2 },
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'networking', label: 'Networking', icon: Network },
  { id: 'ssh', label: 'SSH keys', icon: KeyRound },
  { id: 'firewall', label: 'Firewalls', icon: ShieldCheck },
  { id: 'nameservers', label: 'Nameservers', icon: Globe2 },
  { id: 'advanced', label: 'Advanced', icon: Tags },
  { id: 'review', label: 'Review', icon: Check },
]

const BUDGETS: Array<{
  id: BudgetTier
  label: string
  detail: string
  defaultServerType: string
}> = [
  {
    id: 'usd_5',
    label: '$5/month budget',
    detail: 'CAX11 or CX23 with required mail firewall rules.',
    defaultServerType: 'cax11',
  },
  {
    id: 'usd_6',
    label: '$6/month budget',
    detail: 'Adds CX33 while keeping the launch inside the budget guard.',
    defaultServerType: 'cx33',
  },
]

const SERVER_TYPES: ServerTypeOption[] = [
  {
    id: 'cax11',
    name: 'CAX11',
    category: 'Cost-Optimized',
    architecture: 'Arm64 Ampere',
    vcpu: '2',
    ram: '4 GB',
    disk: '40 GB',
    traffic: '20 TB',
    priceLabel: '$5.49/mo',
    monthlyPrice: 5.49,
    budgetTiers: ['usd_5', 'usd_6'],
    badges: ['Cost effective', 'Low CPU usage'],
  },
  {
    id: 'cx23',
    name: 'CX23',
    category: 'Regular Performance',
    architecture: 'x86 AMD',
    vcpu: '2',
    ram: '4 GB',
    disk: '40 GB',
    traffic: '20 TB',
    priceLabel: '$5 budget class',
    budgetTiers: ['usd_5', 'usd_6'],
    badges: ['x86', 'Balanced'],
  },
  {
    id: 'cx33',
    name: 'CX33',
    category: 'Regular Performance',
    architecture: 'x86 AMD',
    vcpu: '4',
    ram: '8 GB',
    disk: '80 GB',
    traffic: '20 TB',
    priceLabel: '$6 budget class',
    budgetTiers: ['usd_6'],
    badges: ['x86', 'More RAM'],
  },
  {
    id: 'cax21',
    name: 'CAX21',
    category: 'Cost-Optimized',
    architecture: 'Arm64 Ampere',
    vcpu: '4',
    ram: '8 GB',
    disk: '80 GB',
    traffic: '20 TB',
    priceLabel: '$9.49/mo',
    monthlyPrice: 9.49,
    budgetTiers: [],
    badges: ['Above budget', 'Reference'],
  },
  {
    id: 'ccx13',
    name: 'CCX13',
    category: 'General Purpose',
    architecture: 'Dedicated vCPU',
    vcpu: '2',
    ram: '8 GB',
    disk: '80 GB',
    traffic: '20 TB',
    priceLabel: 'Outside budget',
    budgetTiers: [],
    badges: ['Dedicated CPU', 'Later'],
  },
]

const LOCATIONS: LocationOption[] = [
  { id: 'hel1', city: 'Helsinki', region: 'eu-central', badge: 'FI' },
  { id: 'nbg1', city: 'Nuremberg', region: 'eu-central', badge: 'DE' },
  { id: 'fsn1', city: 'Falkenstein', region: 'eu-central', badge: 'DE' },
  { id: 'ash', city: 'Ashburn, VA', region: 'us-east', badge: 'US' },
  { id: 'hil', city: 'Hillsboro, OR', region: 'us-west', badge: 'US' },
  { id: 'sin', city: 'Singapore', region: 'ap-southeast', badge: 'SG' },
]

const OS_IMAGES: ImageOption[] = [
  {
    id: 'ubuntu-24.04',
    name: 'Ubuntu',
    version: '24.04',
    accent: '#e95420',
    supported: true,
  },
  {
    id: 'debian-13',
    name: 'Debian',
    version: '13',
    accent: '#a81d33',
    supported: false,
  },
  {
    id: 'fedora-43',
    name: 'Fedora',
    version: '43',
    accent: '#3c6eb4',
    supported: false,
  },
  {
    id: 'rocky-10',
    name: 'Rocky Linux',
    version: '10',
    accent: '#10b981',
    supported: false,
  },
]

const APP_IMAGES = [
  { name: 'Docker CE', version: 'latest' },
  { name: 'Coolify', version: 'latest' },
  { name: 'LAMP Stack', version: 'latest' },
  { name: 'Nextcloud', version: '30.0.5' },
]

const REQUIRED_FIREWALL_RULES = [
  'SSH 22/tcp',
  'SMTP 25/tcp, 465/tcp, 587/tcp',
  'DNS 53/tcp and 53/udp',
  'HTTP 80/tcp and HTTPS 443/tcp',
  'IMAP 993/tcp',
]

const initialForm = (clientId?: string): WizardForm => ({
  clientId: clientId ?? '',
  name: '',
  hostname: '',
  budgetTier: 'usd_5',
  serverType: 'cax11',
  location: 'hel1',
  image: 'ubuntu-24.04',
  imageTab: 'os',
  sshKeyIds: '',
  firewallId: '',
  publicIpv4: true,
  publicIpv6: true,
  privateNetwork: false,
  provisionNameservers: true,
  backups: false,
  startAfterCreate: true,
  managedLabels: true,
})

const parseSshKeyIds = (value: string) =>
  value
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => (/^\d+$/.test(item) ? Number(item) : item))

const parseFirewallId = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const parsed = Number(trimmed)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

const formatDate = (value?: string | null) => {
  if (!value) return 'Not verified yet'
  return new Date(value).toLocaleString()
}

function ChoiceCard({
  selected,
  disabled,
  onClick,
  children,
}: {
  selected?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'w-full rounded-lg border bg-card p-4 text-left transition-colors',
        'hover:border-foreground/30 focus:outline-none focus:ring-2 focus:ring-primary',
        selected && 'border-primary bg-primary/5',
        disabled && 'cursor-not-allowed opacity-45 hover:border-border',
      )}
      style={selected ? { borderColor: HETZNER_RED } : undefined}
    >
      {children}
    </button>
  )
}

function ToggleRow({
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  title: string
  description: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label
      className={cn(
        'flex items-start gap-3 rounded-lg border border-border p-4',
        disabled ? 'opacity-55' : 'cursor-pointer hover:border-foreground/30',
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 h-4 w-4 rounded border-border text-primary focus:ring-primary"
      />
      <span>
        <span className="block text-sm font-medium text-foreground">
          {title}
        </span>
        <span className="mt-1 block text-sm text-muted-foreground">
          {description}
        </span>
      </span>
    </label>
  )
}

function Field({
  label,
  children,
  description,
}: {
  label: string
  children: ReactNode
  description?: string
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

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-2 text-sm last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium text-foreground">{value}</span>
    </div>
  )
}

export default function LaunchHetznerModal({
  isOpen,
  onClose,
  clientId,
}: LaunchHetznerModalProps) {
  const [form, setForm] = useState<WizardForm>(() => initialForm(clientId))
  const [activeStep, setActiveStep] = useState<WizardStep>('type')
  const { data: clients } = useClients()
  const { data: providers, isLoading: providersLoading } =
    useInfrastructureProviders()
  const provisionHetzner = useProvisionHetznerMailServer()

  const provider = useMemo(
    () =>
      providers?.find((item) => item.provider === 'hetzner' && item.isActive) ??
      providers?.find((item) => item.provider === 'hetzner'),
    [providers],
  )
  const cloudflareProvider = useMemo(
    () =>
      providers?.find(
        (item) => item.provider === 'cloudflare' && item.isActive,
      ) ?? providers?.find((item) => item.provider === 'cloudflare'),
    [providers],
  )
  const porkbunProvider = useMemo(
    () =>
      providers?.find((item) => item.provider === 'porkbun' && item.isActive) ??
      providers?.find((item) => item.provider === 'porkbun'),
    [providers],
  )
  const selectedServerType =
    SERVER_TYPES.find((option) => option.id === form.serverType) ??
    SERVER_TYPES[0]
  const selectedLocation =
    LOCATIONS.find((option) => option.id === form.location) ?? LOCATIONS[0]
  const selectedImage =
    OS_IMAGES.find((option) => option.id === form.image) ?? OS_IMAGES[0]
  const selectedClient = clients?.find((client) => client.id === form.clientId)
  const monthlyTotal =
    selectedServerType.monthlyPrice !== undefined
      ? selectedServerType.monthlyPrice + IPV4_PRICE
      : undefined
  const providerReady = Boolean(provider?.isActive && provider?.hasApiKey)
  const providerSource =
    provider?.source === 'environment' ? 'Coolify env' : 'Settings'
  const cloudflareReady = Boolean(
    cloudflareProvider?.isActive && cloudflareProvider?.hasApiKey,
  )
  const porkbunReady = Boolean(
    porkbunProvider?.isActive && porkbunProvider?.hasApiKey,
  )
  const nameserverProvidersReady = cloudflareReady && porkbunReady

  const setFormValue = <Key extends keyof WizardForm>(
    key: Key,
    value: WizardForm[Key],
  ) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const handleBudgetChange = (budgetTier: BudgetTier) => {
    const budget = BUDGETS.find((item) => item.id === budgetTier) ?? BUDGETS[0]
    const currentType = SERVER_TYPES.find((item) => item.id === form.serverType)
    const nextServerType = currentType?.budgetTiers.includes(budgetTier)
      ? form.serverType
      : budget.defaultServerType

    setForm((current) => ({
      ...current,
      budgetTier,
      serverType: nextServerType,
    }))
  }

  const handleClose = () => {
    setForm(initialForm(clientId))
    setActiveStep('type')
    onClose()
  }

  const handleSubmit = async () => {
    if (!form.clientId) {
      toast.error('Choose a client before launching a Hetzner server')
      return
    }
    if (!providerReady || !provider) {
      toast.error('Add a Hetzner API token in Coolify env or Settings first')
      return
    }
    if (form.provisionNameservers && !nameserverProvidersReady) {
      toast.error(
        'Configure Cloudflare DNS and Porkbun Registrar in Coolify env or Settings first',
      )
      return
    }
    if (form.firewallId.trim() && !parseFirewallId(form.firewallId)) {
      toast.error('Firewall ID must be a positive number')
      return
    }

    const toastId = toast.loading('Launching Hetzner mail server...')
    try {
      const result = await provisionHetzner.mutateAsync({
        clientId: form.clientId,
        providerId: provider.id,
        name: form.name.trim() || undefined,
        hostname: form.hostname.trim() || undefined,
        location: form.location,
        serverType: form.serverType,
        budgetTier: form.budgetTier,
        image: form.image,
        sshKeyIds: parseSshKeyIds(form.sshKeyIds),
        createFirewall: true,
        firewallId: parseFirewallId(form.firewallId),
        provisionNameservers: form.provisionNameservers,
        startAfterCreate: form.startAfterCreate,
      })

      if ('error' in result) {
        toast.error(result.error, { id: toastId })
        return
      }

      toast.success(`${result.server.name} launched and added to Servers`, {
        id: toastId,
      })
      handleClose()
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Hetzner launch failed',
        { id: toastId },
      )
    }
  }

  if (!isOpen) return null

  const renderTypeStep = () => (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">Type</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose the budget guard first, then pick a compatible server type.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {BUDGETS.map((budget) => (
          <ChoiceCard
            key={budget.id}
            selected={form.budgetTier === budget.id}
            onClick={() => handleBudgetChange(budget.id)}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-foreground">{budget.label}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {budget.detail}
                </p>
              </div>
              {form.budgetTier === budget.id && (
                <Check
                  className="h-4 w-4 shrink-0"
                  style={{ color: HETZNER_RED }}
                />
              )}
            </div>
          </ChoiceCard>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="Client"
          description="A client is required so DNS namespace and mail inventory can be allocated."
        >
          <select
            value={form.clientId}
            onChange={(event) => setFormValue('clientId', event.target.value)}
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
          description="Optional. Leave blank to use the generated hostname."
        >
          <input
            value={form.name}
            onChange={(event) => setFormValue('name', event.target.value)}
            placeholder="smtp-fundable-001"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
          />
        </Field>
        <Field
          label="Hostname"
          description="Optional. Automatic hostnames use your SMTPInfra zone."
        >
          <input
            value={form.hostname}
            onChange={(event) => setFormValue('hostname', event.target.value)}
            placeholder="smtp-client-001.smtpinfra.com"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
          />
        </Field>
      </div>

      {(
        ['Cost-Optimized', 'Regular Performance', 'General Purpose'] as const
      ).map((category) => (
        <div key={category} className="space-y-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-muted-foreground" />
            <h4 className="font-semibold text-foreground">{category}</h4>
          </div>
          <div className="grid gap-3">
            {SERVER_TYPES.filter((option) => option.category === category).map(
              (option) => {
                const available = option.budgetTiers.includes(form.budgetTier)
                const selected = form.serverType === option.id
                return (
                  <ChoiceCard
                    key={option.id}
                    selected={selected}
                    disabled={!available}
                    onClick={() => setFormValue('serverType', option.id)}
                  >
                    <div className="grid gap-4 md:grid-cols-[1fr_auto]">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-base font-semibold text-foreground">
                            {option.name}
                          </p>
                          {option.badges.map((badge) => (
                            <span
                              key={badge}
                              className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground"
                            >
                              {badge}
                            </span>
                          ))}
                          {!available && (
                            <span className="rounded-md bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">
                              Outside selected budget
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-sm text-muted-foreground">
                          {option.architecture}
                        </p>
                      </div>
                      <div className="grid min-w-[280px] grid-cols-5 gap-3 text-center text-sm">
                        <div>
                          <p className="font-semibold text-foreground">
                            {option.vcpu}
                          </p>
                          <p className="text-xs text-muted-foreground">vCPU</p>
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
                          <p className="font-semibold text-foreground">
                            {option.traffic}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Traffic
                          </p>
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
                    </div>
                  </ChoiceCard>
                )
              },
            )}
          </div>
        </div>
      ))}
    </div>
  )

  const renderLocationStep = () => (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">Location</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Select the datacenter region for the mail server and its primary IP.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {LOCATIONS.map((location) => (
          <ChoiceCard
            key={location.id}
            selected={form.location === location.id}
            disabled={location.disabled}
            onClick={() => setFormValue('location', location.id)}
          >
            <div className="flex items-center gap-4">
              <span className="flex h-10 w-14 items-center justify-center rounded-md border border-border bg-muted text-sm font-semibold text-foreground">
                {location.badge}
              </span>
              <span>
                <span className="block font-semibold text-foreground">
                  {location.city}
                </span>
                <span className="text-sm text-muted-foreground">
                  {location.region}
                </span>
              </span>
              {form.location === location.id && (
                <Check
                  className="ml-auto h-4 w-4"
                  style={{ color: HETZNER_RED }}
                />
              )}
            </div>
          </ChoiceCard>
        ))}
      </div>
    </div>
  )

  const renderImageStep = () => (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">Image</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Ubuntu 24.04 is used for the automatic Postfix, Dovecot, OpenDKIM,
          Rspamd, Fail2ban, TLS, and PowerDNS setup.
        </p>
      </div>

      <div className="flex gap-2 border-b border-border">
        {(['os', 'apps'] as ImageTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFormValue('imageTab', tab)}
            className={cn(
              'border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              form.imageTab === tab
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            style={
              form.imageTab === tab
                ? { borderBottomColor: HETZNER_RED }
                : undefined
            }
          >
            {tab === 'os' ? 'OS Images' : 'Apps'}
          </button>
        ))}
      </div>

      {form.imageTab === 'os' ? (
        <div className="grid gap-3 md:grid-cols-2">
          {OS_IMAGES.map((image) => (
            <ChoiceCard
              key={image.id}
              selected={form.image === image.id}
              disabled={!image.supported}
              onClick={() => setFormValue('image', image.id)}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className="h-10 w-10 rounded-lg"
                    style={{ backgroundColor: image.accent }}
                  />
                  <div>
                    <p className="font-semibold text-foreground">
                      {image.name}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {image.version}
                    </p>
                  </div>
                </div>
                {image.supported ? (
                  form.image === image.id && (
                    <Check className="h-4 w-4" style={{ color: HETZNER_RED }} />
                  )
                ) : (
                  <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
                    Later
                  </span>
                )}
              </div>
            </ChoiceCard>
          ))}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {APP_IMAGES.map((image) => (
            <ChoiceCard key={image.name} disabled onClick={() => undefined}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Cloud className="h-8 w-8 text-muted-foreground" />
                  <div>
                    <p className="font-semibold text-foreground">
                      {image.name}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {image.version}
                    </p>
                  </div>
                </div>
                <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
                  Mail stack uses OS image
                </span>
              </div>
            </ChoiceCard>
          ))}
        </div>
      )}
    </div>
  )

  const renderNetworkingStep = () => (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">Networking</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Public networking stays enabled so SMTP, IMAP, DNS, and HTTPS checks
          can reach the server.
        </p>
      </div>
      <div className="grid gap-3">
        <ToggleRow
          title="Public IPv4"
          description="Required for PTR, SMTP delivery, and DNS authority checks."
          checked={form.publicIpv4}
          disabled
          onChange={() => undefined}
        />
        <ToggleRow
          title="Public IPv6"
          description="Enabled for Hetzner dual-stack networking when available."
          checked={form.publicIpv6}
          disabled
          onChange={() => undefined}
        />
        <ToggleRow
          title="Private networks"
          description="Private network attachment is not used by the mail bootstrap path."
          checked={form.privateNetwork}
          disabled
          onChange={() => undefined}
        />
      </div>
    </div>
  )

  const renderSshStep = () => (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">SSH Keys</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Hetzner injects these project SSH keys at server creation and
          SMTPInfra uses them for the provision user.
        </p>
      </div>

      <Field
        label="SSH key IDs"
        description="Comma or space separated IDs. Leave blank to use HETZNER_DEFAULT_SSH_KEY_IDS."
      >
        <input
          value={form.sshKeyIds}
          onChange={(event) => setFormValue('sshKeyIds', event.target.value)}
          placeholder="1234567, 9876543"
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
        />
      </Field>

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            A project SSH key is required for automated domain DNS, DKIM, and
            mailbox provisioning after launch.
          </p>
        </div>
      </div>
    </div>
  )

  const renderFirewallStep = () => (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">Firewalls</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          The managed mail firewall is required and syncs the rules needed by
          SMTPInfra.
        </p>
      </div>

      <div className="rounded-lg border border-border p-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-primary/10 p-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
          </div>
          <div className="flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-foreground">
                  Managed mail firewall
                </p>
                <p className="text-sm text-muted-foreground">
                  Missing mail and DNS rules are added before the server is
                  accepted.
                </p>
              </div>
              <span className="rounded-md bg-green-100 px-2 py-1 text-xs font-medium text-green-700">
                Required
              </span>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {REQUIRED_FIREWALL_RULES.map((rule) => (
                <div
                  key={rule}
                  className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm text-foreground"
                >
                  <Check className="h-3.5 w-3.5 text-green-600" />
                  {rule}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Field
        label="Existing firewall ID"
        description="Optional. When set, SMTPInfra merges the required mail rules into that firewall and applies it to the new server."
      >
        <input
          value={form.firewallId}
          onChange={(event) => setFormValue('firewallId', event.target.value)}
          placeholder="e.g., 18273645"
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
        />
      </Field>
    </div>
  )

  const renderNameserversStep = () => {
    const labelSource =
      form.hostname.trim() ||
      form.name.trim() ||
      selectedClient?.name ||
      'mail-server'
    const normalizedLabel = labelSource
      .trim()
      .toLowerCase()
      .replace(/\.smtpinfra\.com$/, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
    const previewLabel = normalizedLabel || 'mail-server'
    const previewNameservers = [
      `ns-${previewLabel}-1.smtpinfra.com`,
      `ns-${previewLabel}-2.smtpinfra.com`,
    ]

    return (
      <div className="space-y-6">
        <div>
          <h3 className="text-lg font-semibold text-foreground">Nameservers</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Create parent-zone A records and registrar glue so the new server
            can answer as an authoritative nameserver.
          </p>
        </div>

        <ToggleRow
          title="Automate nameserver DNS and glue"
          description="Cloudflare creates DNS-only A records. Porkbun creates registrar glue. PowerDNS serves authoritative DNS on port 53."
          checked={form.provisionNameservers}
          onChange={(checked) => setFormValue('provisionNameservers', checked)}
        />

        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-border p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Cloud className="h-4 w-4 text-muted-foreground" />
                <p className="font-medium text-foreground">Cloudflare DNS</p>
              </div>
              <span
                className={cn(
                  'rounded-full px-2 py-1 text-xs font-medium',
                  cloudflareReady
                    ? 'bg-green-100 text-green-700'
                    : 'bg-muted text-muted-foreground',
                )}
              >
                {cloudflareReady ? 'Connected' : 'Missing'}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Creates `A` records with `proxied=false` for the mail hostname and
              both nameserver hostnames.
            </p>
          </div>

          <div className="rounded-lg border border-border p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Globe2 className="h-4 w-4 text-muted-foreground" />
                <p className="font-medium text-foreground">Porkbun Glue</p>
              </div>
              <span
                className={cn(
                  'rounded-full px-2 py-1 text-xs font-medium',
                  porkbunReady
                    ? 'bg-green-100 text-green-700'
                    : 'bg-muted text-muted-foreground',
                )}
              >
                {porkbunReady ? 'Connected' : 'Missing'}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Creates or updates registrar host glue for the generated
              nameserver hostnames.
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-border p-4">
          <p className="mb-3 font-medium text-foreground">
            Generated nameservers
          </p>
          <div className="grid gap-2">
            {previewNameservers.map((nameserver) => (
              <div
                key={nameserver}
                className="rounded-md bg-muted px-3 py-2 text-sm font-medium text-foreground"
              >
                {nameserver}
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Final hostnames use the allocated server hostname when the app
            generates one automatically.
          </p>
        </div>
      </div>
    )
  }

  const renderAdvancedStep = () => (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">Advanced</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Mail server defaults are locked to keep automated setup repeatable.
        </p>
      </div>
      <div className="grid gap-3">
        <ToggleRow
          title="Start after create"
          description="Boot immediately so cloud-init can install and configure the mail stack."
          checked={form.startAfterCreate}
          onChange={(checked) => setFormValue('startAfterCreate', checked)}
        />
        <ToggleRow
          title="Backups"
          description="Hetzner backups are not attached by the current mail provisioning path."
          checked={form.backups}
          disabled
          onChange={() => undefined}
        />
        <ToggleRow
          title="Managed labels"
          description="Labels include managed_by=smtpinfra, purpose=mail-server, and the client slug."
          checked={form.managedLabels}
          disabled
          onChange={() => undefined}
        />
      </div>

      <div className="rounded-lg border border-border p-4">
        <div className="flex items-start gap-3">
          <Layers className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <p className="font-medium text-foreground">Cloud config</p>
            <p className="mt-1 text-sm text-muted-foreground">
              The generated cloud-init installs Postfix, Dovecot, OpenDKIM,
              Rspamd, Fail2ban, TLS automation, PowerDNS, firewall rules, queue
              health checks, and mailbox scripts.
            </p>
          </div>
        </div>
      </div>
    </div>
  )

  const renderReviewStep = () => (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-foreground">Review</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Launch creates the Hetzner server, applies the firewall, publishes the
          platform DNS record, and adds the server to inventory.
        </p>
      </div>

      {!providerReady && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="flex items-start gap-3">
            <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Hetzner API token required</p>
              <p className="mt-1">
                Add a Read & Write token in Coolify env or connect one in
                Settings before launching.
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
      )}

      {form.provisionNameservers && !nameserverProvidersReady && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="flex items-start gap-3">
            <Globe2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Nameserver providers required</p>
              <p className="mt-1">
                Configure Cloudflare DNS and Porkbun Registrar in Coolify env or
                Settings before launching with automated nameservers.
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
      )}

      <div className="rounded-lg border border-border p-4">
        <SummaryRow label="Provider" value="Hetzner Cloud" />
        <SummaryRow
          label="Token"
          value={providerReady ? 'Connected' : 'Missing'}
        />
        <SummaryRow
          label="Client"
          value={selectedClient?.name ?? 'Not selected'}
        />
        <SummaryRow label="Type" value={selectedServerType.name} />
        <SummaryRow label="Location" value={selectedLocation.city} />
        <SummaryRow
          label="Image"
          value={`${selectedImage.name} ${selectedImage.version}`}
        />
        <SummaryRow
          label="Firewall"
          value={
            form.firewallId.trim()
              ? `Sync ${form.firewallId.trim()}`
              : 'Create managed firewall'
          }
        />
        <SummaryRow
          label="Nameservers"
          value={form.provisionNameservers ? 'Cloudflare + Porkbun' : 'Skip'}
        />
        <SummaryRow
          label="SSH keys"
          value={
            parseSshKeyIds(form.sshKeyIds).length > 0
              ? `${parseSshKeyIds(form.sshKeyIds).length} keys`
              : 'Provider default'
          }
        />
      </div>
    </div>
  )

  const stepContent: Record<WizardStep, React.ReactNode> = {
    type: renderTypeStep(),
    location: renderLocationStep(),
    image: renderImageStep(),
    networking: renderNetworkingStep(),
    ssh: renderSshStep(),
    firewall: renderFirewallStep(),
    nameservers: renderNameserversStep(),
    advanced: renderAdvancedStep(),
    review: renderReviewStep(),
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative flex h-[min(92vh,920px)] w-full max-w-6xl overflow-hidden rounded-lg border border-border bg-card shadow-xl">
        <div className="flex min-w-0 flex-1 flex-col">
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
                  Provision a mail-ready server with DNS-safe firewall rules.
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

          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[220px_1fr]">
            <nav className="border-b border-border bg-muted/25 p-3 lg:border-b-0 lg:border-r">
              <div className="grid grid-cols-2 gap-2 lg:block lg:space-y-1">
                {STEPS.map((step) => {
                  const Icon = step.icon
                  const active = activeStep === step.id
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => setActiveStep(step.id)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                        active
                          ? 'bg-card font-medium text-foreground shadow-sm'
                          : 'text-muted-foreground hover:bg-card/70 hover:text-foreground',
                      )}
                    >
                      <Icon
                        className="h-4 w-4"
                        style={active ? { color: HETZNER_RED } : undefined}
                      />
                      <span className="truncate">{step.label}</span>
                    </button>
                  )
                })}
              </div>
            </nav>

            <div className="min-h-0 overflow-y-auto p-5">
              {stepContent[activeStep]}
            </div>
          </div>
        </div>

        <aside className="hidden w-80 shrink-0 border-l border-border bg-muted/20 p-5 xl:block">
          <div className="mb-5 flex items-center gap-3">
            <Image
              src="/hetzner-logo.svg"
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 rounded-md"
            />
            <div>
              <p className="font-semibold text-foreground">Hetzner Cloud</p>
              <p className="text-xs text-muted-foreground">
                API token:{' '}
                {providersLoading
                  ? 'Checking...'
                  : providerReady
                    ? 'Ready'
                    : 'Missing'}
              </p>
            </div>
          </div>

          <div className="space-y-1 rounded-lg border border-border bg-card p-4">
            <SummaryRow label="Type" value={selectedServerType.name} />
            <SummaryRow label="Location" value={selectedLocation.city} />
            <SummaryRow
              label="Image"
              value={`${selectedImage.name} ${selectedImage.version}`}
            />
            <SummaryRow label="Networking" value="IPv4, IPv6" />
            <SummaryRow label="Firewall" value="Mail rules enforced" />
            <SummaryRow
              label="Nameservers"
              value={form.provisionNameservers ? 'Glue enabled' : 'Skipped'}
            />
            <SummaryRow
              label="Client"
              value={selectedClient?.name ?? 'Select client'}
            />
          </div>

          <div className="mt-5 rounded-lg border border-border bg-card p-4">
            <div className="mb-3 flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-muted-foreground" />
              <p className="font-medium text-foreground">Estimate</p>
            </div>
            <SummaryRow label="Server" value={selectedServerType.priceLabel} />
            <SummaryRow label="IPv4" value={`$${IPV4_PRICE.toFixed(2)}/mo`} />
            <div className="mt-3 flex items-end justify-between">
              <span className="text-sm font-medium text-muted-foreground">
                Total
              </span>
              <span
                className="text-xl font-semibold"
                style={{ color: HETZNER_RED }}
              >
                {monthlyTotal !== undefined
                  ? `$${monthlyTotal.toFixed(2)}/mo`
                  : BUDGETS.find((budget) => budget.id === form.budgetTier)
                      ?.label}
              </span>
            </div>
          </div>

          <div className="mt-5 rounded-lg border border-border bg-card p-4">
            <div className="mb-2 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-green-600" />
              <p className="font-medium text-foreground">DNS protected</p>
            </div>
            <p className="text-sm text-muted-foreground">
              TCP and UDP 53 are part of the enforced rule set before the server
              is marked ready.
            </p>
          </div>
        </aside>

        <div className="absolute bottom-0 left-0 right-0 flex items-center justify-between border-t border-border bg-card px-5 py-4 xl:left-auto xl:w-80 xl:border-l">
          <div className="text-xs text-muted-foreground">
            Hetzner credential:{' '}
            {provider?.source === 'environment'
              ? providerSource
              : formatDate(provider?.lastVerifiedAt)}
          </div>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={
              provisionHetzner.isPending ||
              !form.clientId ||
              !providerReady ||
              (form.provisionNameservers && !nameserverProvidersReady) ||
              selectedImage.id !== 'ubuntu-24.04'
            }
            className="rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: HETZNER_RED }}
          >
            {provisionHetzner.isPending ? 'Launching...' : 'Create & Launch'}
          </button>
        </div>
      </div>
    </div>
  )
}
