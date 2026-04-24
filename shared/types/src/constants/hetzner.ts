export const HETZNER_MAIL_SERVER_TYPES = ['cax11', 'cx33'] as const
export type HetznerMailServerType = (typeof HETZNER_MAIL_SERVER_TYPES)[number]

export const HETZNER_LOCATION_IDS = [
  'nbg1',
  'fsn1',
  'hel1',
  'ash',
  'hil',
  'sin',
] as const
export type HetznerLocationId = (typeof HETZNER_LOCATION_IDS)[number]

export const HETZNER_LOCATION_DETAILS: Record<
  HetznerLocationId,
  {
    code: HetznerLocationId
    name: string
    region: string
    zone: string
  }
> = {
  nbg1: {
    code: 'nbg1',
    name: 'Nuremberg, Germany',
    region: 'EU Central',
    zone: 'eu-central',
  },
  fsn1: {
    code: 'fsn1',
    name: 'Falkenstein, Germany',
    region: 'EU Central',
    zone: 'eu-central',
  },
  hel1: {
    code: 'hel1',
    name: 'Helsinki, Finland',
    region: 'EU Central',
    zone: 'eu-central',
  },
  ash: {
    code: 'ash',
    name: 'Ashburn, VA',
    region: 'US East',
    zone: 'us-east',
  },
  hil: {
    code: 'hil',
    name: 'Hillsboro, OR',
    region: 'US West',
    zone: 'us-west',
  },
  sin: {
    code: 'sin',
    name: 'Singapore',
    region: 'AP Southeast',
    zone: 'ap-southeast',
  },
}

export const HETZNER_ALLOWED_LOCATIONS_BY_SERVER_TYPE: Record<
  HetznerMailServerType,
  readonly HetznerLocationId[]
> = {
  cax11: ['nbg1', 'fsn1', 'hel1'],
  cx33: ['ash', 'hil', 'nbg1', 'fsn1', 'hel1', 'sin'],
}

export const HETZNER_DEFAULT_LOCATION_BY_SERVER_TYPE: Record<
  HetznerMailServerType,
  HetznerLocationId
> = {
  cax11: 'nbg1',
  cx33: 'ash',
}

export function isHetznerMailServerType(
  value: string,
): value is HetznerMailServerType {
  return HETZNER_MAIL_SERVER_TYPES.includes(value as HetznerMailServerType)
}

export function isHetznerLocationId(value: string): value is HetznerLocationId {
  return HETZNER_LOCATION_IDS.includes(value as HetznerLocationId)
}

export function getAllowedHetznerLocationsForServerType(
  serverType: HetznerMailServerType,
): HetznerLocationId[] {
  return [...HETZNER_ALLOWED_LOCATIONS_BY_SERVER_TYPE[serverType]]
}

export function getDefaultHetznerLocationForServerType(
  serverType: HetznerMailServerType,
): HetznerLocationId {
  return HETZNER_DEFAULT_LOCATION_BY_SERVER_TYPE[serverType]
}

export function normalizeHetznerLocationForServerType(
  serverType: HetznerMailServerType,
  location?: string | null,
): HetznerLocationId {
  if (location && isHetznerLocationId(location)) {
    const allowed = HETZNER_ALLOWED_LOCATIONS_BY_SERVER_TYPE[serverType]
    if (allowed.includes(location)) {
      return location
    }
  }

  return getDefaultHetznerLocationForServerType(serverType)
}
