export const SERVER_LAUNCH_PROVIDER_IDS = [
  'hetzner',
  'contabo',
  'vultr',
  'rarecloud',
  'ovhcloud',
] as const

export type ServerLaunchProviderId = (typeof SERVER_LAUNCH_PROVIDER_IDS)[number]

export const INFRASTRUCTURE_PROVIDER_IDS = [
  ...SERVER_LAUNCH_PROVIDER_IDS,
  'cloudflare',
  'porkbun',
] as const

export type InfrastructureProviderId =
  (typeof INFRASTRUCTURE_PROVIDER_IDS)[number]

export type ServerLaunchBuild = {
  id: string
  provider: ServerLaunchProviderId
  name: string
  description: string
  vcpu: string
  ram: string
  disk: string
  bandwidth?: string
  priceLabel: string
  monthlyPrice?: number
  budgetTier?: 'usd_5' | 'usd_6'
  recommended?: boolean
}

export type ServerLaunchProviderDetails = {
  id: ServerLaunchProviderId
  name: string
  menuLabel: string
  domain: string
  logoDomain: string
  brandColor: string
  shortDescription: string
  adapterStatus: 'verified' | 'pending'
  adapterNote: string
  builds: readonly ServerLaunchBuild[]
}

export const SERVER_LAUNCH_PROVIDER_DETAILS = {
  hetzner: {
    id: 'hetzner',
    name: 'Hetzner Cloud',
    menuLabel: 'Hetzner',
    domain: 'hetzner.com',
    logoDomain: 'hetzner.com',
    brandColor: '#d50c2d',
    shortDescription: 'Verified cloud-init mail server workflow.',
    adapterStatus: 'verified',
    adapterNote:
      'Hetzner is the currently verified create, DNS, PTR, firewall, inventory, test, and deprovision workflow.',
    builds: [
      {
        id: 'cax11',
        provider: 'hetzner',
        name: 'CAX11',
        description: 'Lowest-cost isolated client server.',
        vcpu: '2',
        ram: '4 GB',
        disk: '40 GB',
        bandwidth: '20 TB',
        priceLabel: '$5.49/mo',
        monthlyPrice: 5.49,
        budgetTier: 'usd_5',
        recommended: true,
      },
      {
        id: 'cx33',
        provider: 'hetzner',
        name: 'CX33',
        description: 'More CPU and RAM for higher mailbox volume.',
        vcpu: '4',
        ram: '8 GB',
        disk: '80 GB',
        bandwidth: '20 TB',
        priceLabel: 'CX33 rate',
        budgetTier: 'usd_6',
      },
    ],
  },
  contabo: {
    id: 'contabo',
    name: 'Contabo',
    menuLabel: 'Contabo',
    domain: 'contabo.com',
    logoDomain: 'contabo.com',
    brandColor: '#0a9d4f',
    shortDescription:
      'Queued prepaid VPS workflow with Contabo OAuth, cloud-init, PTR, DNS automation, inventory, and cancel-at-term deprovision.',
    adapterStatus: 'verified',
    adapterNote:
      "Contabo is wired through Cam's queued provision/deprovision flow. Launches are prepaid purchases and require explicit acknowledgement before the worker buys the instance.",
    builds: [
      {
        id: 'V153',
        provider: 'contabo',
        name: 'Cloud VPS 4',
        description: 'Lowest-cost isolated client server.',
        vcpu: '4',
        ram: '8 GB',
        disk: '100 GB SSD',
        bandwidth: '32 TB',
        priceLabel: 'from EUR 5.50/mo',
        monthlyPrice: 5.5,
        recommended: true,
      },
      {
        id: 'V159',
        provider: 'contabo',
        name: 'Cloud VPS Plus 4',
        description: 'NVMe storage for higher mailbox volume.',
        vcpu: '4',
        ram: '8 GB',
        disk: '150 GB NVMe',
        bandwidth: '32 TB',
        priceLabel: 'EUR 13.50/mo at 1 month',
        monthlyPrice: 13.5,
      },
    ],
  },
  vultr: {
    id: 'vultr',
    name: 'Vultr',
    menuLabel: 'Vultr',
    domain: 'vultr.com',
    logoDomain: 'vultr.com',
    brandColor: '#007bfc',
    shortDescription: 'Active cloud-init mail server workflow.',
    adapterStatus: 'verified',
    adapterNote:
      'Vultr is wired for API create, cloud-init user_data, PTR, firewall, inventory, DNS automation, reputation enqueue, and deprovision.',
    builds: [
      {
        id: 'vc2-1c-1gb',
        provider: 'vultr',
        name: 'Cloud Compute 1GB',
        description:
          'Leanest Vultr shared CPU instance for a single mail node.',
        vcpu: '1',
        ram: '1 GB',
        disk: '25 GB',
        bandwidth: '1 TB',
        priceLabel: '$5/mo',
        monthlyPrice: 5,
        recommended: true,
      },
      {
        id: 'vc2-1c-2gb',
        provider: 'vultr',
        name: 'Cloud Compute 2GB',
        description: 'Small headroom option for Rspamd and mailbox growth.',
        vcpu: '1',
        ram: '2 GB',
        disk: '55 GB',
        bandwidth: '2 TB',
        priceLabel: '$10/mo',
        monthlyPrice: 10,
      },
    ],
  },
  rarecloud: {
    id: 'rarecloud',
    name: 'RareCloud',
    menuLabel: 'RareCloud',
    domain: 'rarecloud.io',
    logoDomain: 'rarecloud.io',
    brandColor: '#7c3aed',
    shortDescription:
      'API lifecycle candidate; PTR and install-script path need verification.',
    adapterStatus: 'pending',
    adapterNote:
      'RareCloud launch stays gated until support confirms Port 25/PTR and the adapter maps API product IDs for create, bootstrap, firewall, cancel, and deprovision.',
    builds: [
      {
        id: 'starter-kvm',
        provider: 'rarecloud',
        name: 'Starter KVM',
        description: 'Lean classic VPS shape for one mail node.',
        vcpu: '1',
        ram: '1 GB',
        disk: '25 GB',
        bandwidth: '3 TB',
        priceLabel: 'from EUR 2.46/mo',
        monthlyPrice: 2.46,
        recommended: true,
      },
      {
        id: 'core-vps',
        provider: 'rarecloud',
        name: 'Core VPS',
        description: 'More practical RAM floor for the full mail stack.',
        vcpu: '1',
        ram: '2 GB',
        disk: '40 GB',
        bandwidth: '3 TB',
        priceLabel: 'from EUR 5.50/mo',
        monthlyPrice: 5.5,
      },
    ],
  },
  ovhcloud: {
    id: 'ovhcloud',
    name: 'OVHcloud',
    menuLabel: 'OVH',
    domain: 'ovhcloud.com',
    logoDomain: 'ovhcloud.com',
    brandColor: '#123f6d',
    shortDescription: 'Public Cloud path is in feasibility preflight.',
    adapterStatus: 'pending',
    adapterNote:
      'OVH launch stays gated until the OpenStack user_data install-script path is wired and create/PTR/delete tests pass against your Public Cloud project.',
    builds: [
      {
        id: 'vps-1-2027',
        provider: 'ovhcloud',
        name: 'VPS-1',
        description: 'Entry OVH VPS 2027 shape with daily backup included.',
        vcpu: '2',
        ram: '4 GB',
        disk: '40 GB',
        bandwidth: 'Unlimited',
        priceLabel: 'from $4.54/mo',
        monthlyPrice: 4.54,
        recommended: true,
      },
      {
        id: 'd2-2',
        provider: 'ovhcloud',
        name: 'Public Cloud d2-2',
        description:
          'Small Discovery instance for API-first public cloud tests.',
        vcpu: '1',
        ram: '2 GB',
        disk: '25 GB',
        bandwidth: '100 Mbps',
        priceLabel: '$0.0129/hr',
      },
    ],
  },
} as const satisfies Record<ServerLaunchProviderId, ServerLaunchProviderDetails>

export const SERVER_LAUNCH_PROVIDER_OPTIONS = SERVER_LAUNCH_PROVIDER_IDS.map(
  (providerId) => SERVER_LAUNCH_PROVIDER_DETAILS[providerId],
)

export function getDefaultServerLaunchBuild(
  providerId: ServerLaunchProviderId,
) {
  return SERVER_LAUNCH_PROVIDER_DETAILS[providerId].builds[0]
}
