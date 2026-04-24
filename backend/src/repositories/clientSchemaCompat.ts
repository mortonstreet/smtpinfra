type DbErrorWithCode = Error & {
  code?: string
}

const LEGACY_CLIENT_SCHEMA_CODES = new Set(['42P01', '42703', '42704'])

export const isLegacyClientSchemaError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false

  const { code, message } = error as DbErrorWithCode
  if (!LEGACY_CLIENT_SCHEMA_CODES.has(code ?? '')) return false

  const normalizedMessage = message.toLowerCase()

  return (
    normalizedMessage.includes('client') ||
    normalizedMessage.includes('clientid') ||
    normalizedMessage.includes('primarydomain') ||
    normalizedMessage.includes('privacypolicyurl') ||
    normalizedMessage.includes('whoisstatus')
  )
}

export const omitNullClientId = <T extends Record<string, unknown>>(
  data: T,
): T => {
  if (!Object.prototype.hasOwnProperty.call(data, 'clientId')) {
    return data
  }

  if (data.clientId !== null && data.clientId !== undefined) {
    return data
  }

  const { clientId, ...rest } = data
  void clientId
  return rest as T
}

export const omitClientId = <T extends Record<string, unknown>>(data: T): T => {
  if (!Object.prototype.hasOwnProperty.call(data, 'clientId')) {
    return data
  }

  const { clientId, ...rest } = data
  void clientId
  return rest as T
}
