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
     * Must name the term it applies to. Contabo's headline "from" figure is its
     * longest-term rate, never the 1-month default — for V159 that is €10.80 at
     * 24 months against €13.50 at 1 month, a 25% gap.
     */
    priceLabel: string
    /** True where the specs have been seen on a live instance of this product. */
    specsVerified: boolean
    /** True where the price came from Contabo's checkout, not marketing copy. */
    priceVerified: boolean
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
    // Marketing "from" figure. By the V159 pattern this is the 24-month rate,
    // so the 1-month price is materially higher — unknown until checkout.
    priceLabel: 'from €5.50/mo',
    // Confirmed against live instance 203485857: 4 vCPU, 8192 MB, 102400 MB.
    specsVerified: true,
    priceVerified: false,
  },
  V159: {
    id: 'V159',
    name: 'Cloud VPS Plus 4',
    description: 'NVMe storage for higher mailbox volume.',
    vcpu: '4',
    ram: '8 GB',
    // 150 GB, not 100. Read off Contabo's own configure screen.
    disk: '150 GB',
    diskLabel: 'NVMe',
    // From Contabo's checkout: €13.50 at 1 month, €11.48 at 12, €10.80 at 24.
    priceLabel: '€13.50/mo at 1 month',
    // Specs are from the configure screen rather than a live instance: 4 vCPU
    // AMD EPYC, 8 GB, 150 GB NVMe, 5 snapshots, 500 Mbit/s.
    specsVerified: false,
    priceVerified: true,
  },
}

/**
 * Shown once beneath the product grid.
 *
 * Two things here were previously stated wrongly and are corrected from
 * Contabo's own checkout: there is NO setup fee on these products (it shows
 * "No Setup Fee" on every term), and the headline rate is the 24-month one, not
 * 12-month.
 *
 * The term lists also differ by channel, which is not a documentation error but
 * a real split: the API accepts 1, 3, 6 and 12 months, while the web store
 * offers 1, 12 and 24. So 3 and 6 are API-only, and 24 cannot be bought through
 * this app at all.
 */
export const CONTABO_PRICING_NOTE =
  'Contabo’s headline “from” rate is its 24-month price; a 1-month term costs materially more per month (for Cloud VPS Plus 4, €13.50 against €10.80). These products carry no setup fee. Contabo publishes no pricing API, so the amount charged is confirmed only at checkout — and note the web store’s 24-month term is not offered over the API, which accepts 1, 3, 6 and 12 months.'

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
//
// The API and the web store genuinely offer different terms — this is a real
// split, not a documentation error, and the earlier note here claiming "24 does
// not exist" was wrong:
//
//   API       1, 3, 6, 12      <- what this app can buy
//   web store 1, 12, 24        <- what Contabo's checkout shows
//
// So 3 and 6 are API-only, and 24 months is real but unreachable from here.
// api.contabo.com's docs describe the store's terms, not the API's, which is
// why they looked wrong when checked against the spec.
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
