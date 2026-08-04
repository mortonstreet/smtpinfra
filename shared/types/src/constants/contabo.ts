// Contabo exposes no product catalogue endpoint — `products` appears in its spec
// only as prose and as a `productIds` filter on the instance list, so a product ID
// cannot be validated before purchase. This enum is the only constraint; an invalid
// ID is rejected by the purchase call itself, which costs nothing.
export const CONTABO_MAIL_SERVER_PRODUCTS = ['V153', 'V159'] as const
export type ContaboMailServerProduct =
  (typeof CONTABO_MAIL_SERVER_PRODUCTS)[number]

export const CONTABO_PRODUCT_DETAILS: Record<
  ContaboMailServerProduct,
  {
    id: ContaboMailServerProduct
    name: string
    description: string
    vcpu: string
    ram: string
    disk: string
    diskLabel: string
    /**
     * Indicative only. Contabo advertises the longest-term rate, and short terms
     * cost more, so this must not be presented as the price of the selected
     * term. Verify at checkout.
     */
    priceLabel: string
  }
> = {
  V153: {
    id: 'V153',
    name: 'Cloud VPS 4',
    description: 'Lowest-cost isolated client server.',
    vcpu: '4',
    ram: '8 GB',
    disk: '100 GB',
    diskLabel: 'SSD',
    priceLabel: 'from €5.50/mo*',
  },
  V159: {
    id: 'V159',
    name: 'Cloud VPS Plus 4',
    description: 'NVMe storage for higher mailbox volume.',
    vcpu: '4',
    ram: '8 GB',
    disk: '100 GB',
    diskLabel: 'NVMe',
    priceLabel: 'see Contabo*',
  },
}

export const CONTABO_REGIONS = [
  'EU',
  'US-central',
  'US-east',
  'US-west',
  'UK',
  'SIN',
  'AUS',
  'JPN',
  'IND',
] as const
export type ContaboRegion = (typeof CONTABO_REGIONS)[number]

export const CONTABO_REGION_DETAILS: Record<
  ContaboRegion,
  {
    code: ContaboRegion
    name: string
    region: string
  }
> = {
  EU: { code: 'EU', name: 'Germany', region: 'EU Central' },
  'US-central': {
    code: 'US-central',
    name: 'St. Louis, MO',
    region: 'US Central',
  },
  'US-east': { code: 'US-east', name: 'New York, NY', region: 'US East' },
  'US-west': { code: 'US-west', name: 'Seattle, WA', region: 'US West' },
  UK: { code: 'UK', name: 'Portsmouth, UK', region: 'UK' },
  SIN: { code: 'SIN', name: 'Singapore', region: 'AP Southeast' },
  AUS: { code: 'AUS', name: 'Sydney, Australia', region: 'AP Southeast' },
  JPN: { code: 'JPN', name: 'Tokyo, Japan', region: 'AP Northeast' },
  IND: { code: 'IND', name: 'Mumbai, India', region: 'AP South' },
}

// Contabo instances are prepaid for a fixed term. Unlike Hetzner's hourly billing,
// cancelling stops billing only at the end of the term — there is no refund.
//
// Values taken from Contabo's own OpenAPI spec (contabo/cntb,
// CreateInstanceRequest: "Available periods are: 1, 3, 6 and 12 months").
// The web documentation at api.contabo.com claims 1, 12 and 24 — 24 does not
// exist, and 3 and 6 are missing there. Trust the spec, not the web docs.
export const CONTABO_CONTRACT_PERIODS = [1, 3, 6, 12] as const
export type ContaboContractPeriod = (typeof CONTABO_CONTRACT_PERIODS)[number]

export const CONTABO_DEFAULT_PERIOD: ContaboContractPeriod = 1
export const CONTABO_DEFAULT_REGION: ContaboRegion = 'US-east'
export const CONTABO_DEFAULT_PRODUCT: ContaboMailServerProduct = 'V153'

/**
 * Image is resolved by NAME against `GET /v1/compute/images` at preflight, not
 * hardcoded as a UUID. Image IDs are account- and catalogue-specific, so a
 * baked-in ID would either fail after the (non-refundable) purchase or install
 * the wrong OS. Set CONTABO_DEFAULT_IMAGE_ID to pin a specific ID instead.
 */
export const CONTABO_DEFAULT_IMAGE_NAME = 'ubuntu-24.04'

export function isContaboMailServerProduct(
  value: string,
): value is ContaboMailServerProduct {
  return CONTABO_MAIL_SERVER_PRODUCTS.includes(
    value as ContaboMailServerProduct,
  )
}

export function isContaboRegion(value: string): value is ContaboRegion {
  return CONTABO_REGIONS.includes(value as ContaboRegion)
}

export function isContaboContractPeriod(
  value: number,
): value is ContaboContractPeriod {
  return CONTABO_CONTRACT_PERIODS.includes(value as ContaboContractPeriod)
}

export function normalizeContaboRegion(region?: string | null): ContaboRegion {
  if (region && isContaboRegion(region)) return region
  return CONTABO_DEFAULT_REGION
}

export function normalizeContaboPeriod(
  period?: number | null,
): ContaboContractPeriod {
  if (typeof period === 'number' && isContaboContractPeriod(period)) {
    return period
  }
  return CONTABO_DEFAULT_PERIOD
}
