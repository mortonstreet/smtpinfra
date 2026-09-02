export type DomainDnsRecordStatus = {
  verified?: boolean
  error?: string
  code?: string
  record?: string
  checkedAt?: string
  query?: string
  selector?: string
}

export type DomainDnsStatus = {
  provisioned?: boolean
  provisionedAt?: string
  provisionError?: string
  publicDnsVerified?: boolean
  publicDnsCheckedAt?: string
  spf?: DomainDnsRecordStatus
  dkim?: DomainDnsRecordStatus
  dmarc?: DomainDnsRecordStatus
  urlForwarding?: {
    required?: boolean
    configured?: boolean
    status?: 'configured' | 'pending'
    target?: string
    hosts?: string[]
    source?: 'request' | 'client'
    error?: string
    checkedAt?: string
  }
  delegation?: {
    verified?: boolean
    error?: string
    code?: string
    nameservers?: string[]
    expectedNameservers?: string[]
    checkedAt?: string
  }
}

export type DomainDnsStatusState =
  | 'verified'
  | 'provision_failed'
  | 'public_dns_failed'
  | 'public_dns_pending'
  | 'pending'

export function parseDomainDnsStatus(value: unknown): DomainDnsStatus {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as DomainDnsStatus)
        : {}
    } catch {
      return {}
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as DomainDnsStatus)
    : {}
}

export function getDomainDnsStatusSummary(
  dnsStatusValue: unknown,
  verifiedAt?: string | Date | null,
): { state: DomainDnsStatusState; label: string } {
  const dnsStatus = parseDomainDnsStatus(dnsStatusValue)
  const authRecords = [dnsStatus.spf, dnsStatus.dkim, dnsStatus.dmarc]
  const allAuthVerified = authRecords.every(
    (record) => record?.verified === true,
  )
  const delegationSatisfied =
    dnsStatus.delegation?.verified !== false &&
    (dnsStatus.delegation?.verified === true || !dnsStatus.delegation)

  if (delegationSatisfied && allAuthVerified) {
    return { state: 'verified', label: 'Verified' }
  }

  if (dnsStatus.provisioned === false || dnsStatus.provisionError) {
    return { state: 'provision_failed', label: 'Provision failed' }
  }

  const hasAuthCheck = authRecords.some(
    (record) =>
      record &&
      ('verified' in record || Boolean(record.error) || Boolean(record.code)),
  )
  const hasAuthFailure = authRecords.some(
    (record) =>
      record && record.verified === false && (record.error || record.code),
  )
  const hasDelegationFailure =
    dnsStatus.delegation?.verified === false &&
    Boolean(dnsStatus.delegation.error || dnsStatus.delegation.code)

  if (hasDelegationFailure) {
    if (allAuthVerified) {
      return { state: 'public_dns_pending', label: 'DNS propagation pending' }
    }
    return { state: 'public_dns_pending', label: 'Waiting for delegation' }
  }

  if (hasAuthCheck && hasAuthFailure) {
    return { state: 'public_dns_pending', label: 'Public DNS pending' }
  }

  if (verifiedAt || dnsStatus.publicDnsVerified) {
    return { state: 'public_dns_pending', label: 'Recheck DNS' }
  }

  if (dnsStatus.provisioned) {
    return { state: 'public_dns_pending', label: 'Public DNS pending' }
  }

  return { state: 'pending', label: 'Pending DNS' }
}

export function dnsRecordDotClass(record?: DomainDnsRecordStatus) {
  if (record?.verified) return 'bg-green-500'
  if (record?.error || record?.code) return 'bg-red-500'
  return 'bg-gray-300'
}
