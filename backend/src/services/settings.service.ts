import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from 'crypto'
import * as clientRepo from '@/repositories/client.repository'
import * as integrationRepo from '@/repositories/integration.repository'
import * as apiKeyRepo from '@/repositories/api-key.repository'
import * as settingsRepo from '@/repositories/settings.repository'
import * as smartleadIntegration from '@/integrations/smartlead.integration'
import { config } from '@/config'
import {
  IntegrationProvider,
  WorkspaceSettings,
  Integration,
  Client,
  ApiKeyInfo,
  ApiKeyWithSecret,
} from '@shared/types/src'

// AES-256-GCM encryption helpers
const ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex')
const ALGORITHM = 'aes-256-gcm'

const encrypt = (text: string): string => {
  const iv = randomBytes(16)
  const key = Buffer.from(ENCRYPTION_KEY, 'hex')
  const cipher = createCipheriv(ALGORITHM, key, iv)

  let encrypted = cipher.update(text, 'utf8', 'hex')
  encrypted += cipher.final('hex')

  const authTag = cipher.getAuthTag()

  // Format: iv:authTag:encrypted
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`
}

const decrypt = (encryptedText: string): string => {
  const parts = encryptedText.split(':')

  // Handle legacy base64-encoded values (for backward compatibility)
  if (parts.length !== 3) {
    return Buffer.from(encryptedText, 'base64').toString('utf8')
  }

  const [ivHex, authTagHex, encrypted] = parts
  const iv = Buffer.from(ivHex, 'hex')
  const authTag = Buffer.from(authTagHex, 'hex')
  const key = Buffer.from(ENCRYPTION_KEY, 'hex')

  const decipher = createDecipheriv(ALGORITHM, key, iv)
  decipher.setAuthTag(authTag)

  let decrypted = decipher.update(encrypted, 'hex', 'utf8')
  decrypted += decipher.final('utf8')

  return decrypted
}

const hashApiKey = (key: string): string => {
  return createHash('sha256').update(key).digest('hex')
}

const generateApiKey = (): string => {
  const prefix = 'sk_live_'
  const randomPart = randomBytes(24).toString('hex')
  return `${prefix}${randomPart}`
}

const slugifyName = (name: string): string => {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

const mapClient = (client: {
  id: string
  organizationId: string
  name: string
  slug: string
  description: string | null
  smartleadApiKey: string | null
  smartleadIsActive: boolean
  smartleadLastVerifiedAt: Date | null
  createdAt: Date
  updatedAt: Date
  serverCount?: number
  domainCount?: number
  inboxCount?: number
}): Client => ({
  id: client.id,
  organizationId: client.organizationId,
  name: client.name,
  slug: client.slug,
  description: client.description,
  hasSmartleadApiKey: Boolean(client.smartleadApiKey),
  smartleadIsActive: client.smartleadIsActive,
  smartleadLastVerifiedAt: client.smartleadLastVerifiedAt,
  createdAt: client.createdAt,
  updatedAt: client.updatedAt,
  serverCount: client.serverCount,
  domainCount: client.domainCount,
  inboxCount: client.inboxCount,
})

const generateUniqueClientSlug = async (
  organizationId: string,
  name: string,
): Promise<string> => {
  const baseSlug =
    slugifyName(name) || `client-${randomBytes(4).toString('hex')}`
  let candidate = baseSlug
  let suffix = 2

  while (await clientRepo.findBySlug(organizationId, candidate)) {
    candidate = `${baseSlug}-${suffix}`
    suffix += 1
  }

  return candidate
}

// Client services
export const listClients = async (
  organizationId: string,
  options?: {
    search?: string
    limit?: number
  },
): Promise<Client[]> => {
  const clients = await clientRepo.getAllWithCounts(organizationId, options)
  return clients.map(mapClient)
}

export const createClient = async (
  organizationId: string,
  data: {
    name: string
    description?: string
    smartleadApiKey?: string
  },
): Promise<Client> => {
  const slug = await generateUniqueClientSlug(organizationId, data.name)
  const client = await clientRepo.create({
    organizationId,
    name: data.name.trim(),
    slug,
    description: data.description?.trim() || null,
    ...(data.smartleadApiKey
      ? { smartleadApiKey: encrypt(data.smartleadApiKey.trim()) }
      : {}),
    smartleadIsActive: true,
  })

  return mapClient(client)
}

export const updateClient = async (
  organizationId: string,
  clientId: string,
  data: {
    name?: string
    description?: string | null
    smartleadApiKey?: string
    clearSmartleadApiKey?: boolean
    smartleadIsActive?: boolean
  },
): Promise<Client> => {
  const current = await clientRepo.findById(organizationId, clientId)
  if (!current) {
    throw new Error('Client not found')
  }

  const updateData: Record<string, unknown> = {}

  if (data.name && data.name.trim() && data.name.trim() !== current.name) {
    updateData.name = data.name.trim()
    updateData.slug = await generateUniqueClientSlug(organizationId, data.name)
  }

  if (data.description !== undefined) {
    updateData.description = data.description?.trim() || null
  }

  if (data.smartleadApiKey !== undefined) {
    updateData.smartleadApiKey = encrypt(data.smartleadApiKey.trim())
    updateData.smartleadIsActive = true
  }

  if (data.clearSmartleadApiKey) {
    updateData.smartleadApiKey = null
    updateData.smartleadIsActive = false
    updateData.smartleadLastVerifiedAt = null
  }

  if (data.smartleadIsActive !== undefined) {
    updateData.smartleadIsActive = data.smartleadIsActive
  }

  const client = await clientRepo.update(organizationId, clientId, updateData)
  if (!client) {
    throw new Error('Client not found')
  }

  return mapClient(client)
}

export const deleteClient = async (
  organizationId: string,
  clientId: string,
): Promise<void> => {
  const deleted = await clientRepo.remove(organizationId, clientId)
  if (!deleted) {
    throw new Error('Client not found')
  }
}

export const verifyClientSmartlead = async (
  organizationId: string,
  clientId: string,
): Promise<{ success: boolean; message: string }> => {
  const client = await clientRepo.findById(organizationId, clientId)
  if (!client) {
    throw new Error('Client not found')
  }

  if (!client.smartleadApiKey) {
    throw new Error('Client Smartlead integration not configured')
  }

  const result = await smartleadIntegration.verifyApiKey(
    decrypt(client.smartleadApiKey),
  )

  if (result.valid) {
    await clientRepo.update(organizationId, clientId, {
      smartleadLastVerifiedAt: new Date(),
      smartleadIsActive: true,
    })
  }

  return { success: result.valid, message: result.message }
}

// Integration Services
export const listIntegrations = async (
  organizationId: string,
): Promise<Integration[]> => {
  const integrations =
    await integrationRepo.findByOrganizationId(organizationId)
  return integrations.map((i) => ({
    id: i.id,
    organizationId: i.organizationId,
    provider: i.provider as IntegrationProvider,
    isActive: i.isActive,
    lastVerifiedAt: i.lastVerifiedAt,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
  }))
}

export const createIntegration = async (
  organizationId: string,
  provider: IntegrationProvider,
  apiKey: string,
): Promise<Integration> => {
  const existing = await integrationRepo.findByOrganizationAndProvider(
    organizationId,
    provider,
  )
  if (existing) {
    throw new Error(`Integration for ${provider} already exists`)
  }

  const encrypted = encrypt(apiKey)
  const integration = await integrationRepo.create({
    organizationId,
    provider,
    apiKey: encrypted,
  })

  return {
    id: integration.id,
    organizationId: integration.organizationId,
    provider: integration.provider as IntegrationProvider,
    isActive: integration.isActive,
    lastVerifiedAt: integration.lastVerifiedAt,
    createdAt: integration.createdAt,
    updatedAt: integration.updatedAt,
  }
}

export const updateIntegration = async (
  organizationId: string,
  provider: IntegrationProvider,
  data: { apiKey?: string; isActive?: boolean },
): Promise<Integration> => {
  const updateData: { apiKey?: string; isActive?: boolean } = {}

  if (data.apiKey !== undefined) {
    updateData.apiKey = encrypt(data.apiKey)
  }
  if (data.isActive !== undefined) {
    updateData.isActive = data.isActive
  }

  const integration = await integrationRepo.update(
    organizationId,
    provider,
    updateData,
  )

  return {
    id: integration.id,
    organizationId: integration.organizationId,
    provider: integration.provider as IntegrationProvider,
    isActive: integration.isActive,
    lastVerifiedAt: integration.lastVerifiedAt,
    createdAt: integration.createdAt,
    updatedAt: integration.updatedAt,
  }
}

export const deleteIntegration = async (
  organizationId: string,
  provider: IntegrationProvider,
): Promise<void> => {
  await integrationRepo.deleteByOrganizationAndProvider(
    organizationId,
    provider,
  )
}

export const verifyIntegration = async (
  organizationId: string,
  provider: IntegrationProvider,
): Promise<{ success: boolean; message: string }> => {
  const integration = await integrationRepo.findByOrganizationAndProvider(
    organizationId,
    provider,
  )
  if (!integration) {
    throw new Error(`Integration for ${provider} not found`)
  }

  try {
    const apiKey = decrypt(integration.apiKey)

    if (provider === 'smartlead') {
      const result = await smartleadIntegration.verifyApiKey(apiKey)
      if (!result.valid) {
        return { success: false, message: result.message }
      }
    } else if (provider === 'instantly') {
      // TODO: implement Instantly verification
    }

    // Update last verified timestamp
    await integrationRepo.update(organizationId, provider, {
      lastVerifiedAt: new Date(),
    })

    return { success: true, message: 'API key verified successfully' }
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Verification failed',
    }
  }
}

// API Key Services
export const listApiKeys = async (
  organizationId: string,
): Promise<ApiKeyInfo[]> => {
  const keys = await apiKeyRepo.findByOrganizationId(organizationId)
  return keys.map((k) => ({
    id: k.id,
    organizationId: k.organizationId,
    name: k.name,
    keyPrefix: k.keyPrefix,
    lastUsedAt: k.lastUsedAt,
    expiresAt: k.expiresAt,
    createdAt: k.createdAt,
  }))
}

export const createApiKey = async (
  organizationId: string,
  name: string,
  expiresAt?: Date,
): Promise<ApiKeyWithSecret> => {
  const key = generateApiKey()
  const keyHash = hashApiKey(key)
  const keyPrefix = key.substring(0, 12)

  const apiKey = await apiKeyRepo.create({
    organizationId,
    name,
    keyHash,
    keyPrefix,
    expiresAt,
  })

  return {
    id: apiKey.id,
    organizationId: apiKey.organizationId,
    name: apiKey.name,
    keyPrefix: apiKey.keyPrefix,
    lastUsedAt: apiKey.lastUsedAt,
    expiresAt: apiKey.expiresAt,
    createdAt: apiKey.createdAt,
    key, // Only returned on creation
  }
}

export const deleteApiKey = async (
  organizationId: string,
  keyId: string,
): Promise<void> => {
  await apiKeyRepo.deleteById(keyId, organizationId)
}

export const validateApiKey = async (
  key: string,
): Promise<{ valid: boolean; organizationId?: string }> => {
  const keyPrefix = key.substring(0, 12)
  const keyHash = hashApiKey(key)

  const keys = await apiKeyRepo.findByKeyPrefix(keyPrefix)
  const matchingKey = keys.find((k) => k.keyHash === keyHash)

  if (!matchingKey) {
    return { valid: false }
  }

  // Check expiration
  if (matchingKey.expiresAt && new Date(matchingKey.expiresAt) < new Date()) {
    return { valid: false }
  }

  // Update last used
  await apiKeyRepo.updateLastUsed(matchingKey.id)

  return { valid: true, organizationId: matchingKey.organizationId }
}

// Workspace Settings Services
export const getWorkspaceSettings = async (
  organizationId: string,
): Promise<WorkspaceSettings> => {
  return await settingsRepo.getSettings(organizationId)
}

export const updateWorkspaceSettings = async (
  organizationId: string,
  settings: Partial<WorkspaceSettings>,
): Promise<WorkspaceSettings> => {
  return await settingsRepo.updateSettings(organizationId, settings)
}

/**
 * Fetch and decrypt the stored API key for a given integration provider.
 * Returns null if no integration is configured for that provider.
 */
export const getDecryptedIntegrationKey = async (
  organizationId: string,
  provider: IntegrationProvider,
): Promise<string | null> => {
  const integration = await integrationRepo.findByOrganizationAndProvider(
    organizationId,
    provider,
  )
  if (!integration || !integration.apiKey) {
    if (provider === 'smartlead' && config.smartlead.apiKey) {
      return config.smartlead.apiKey
    }

    return null
  }
  return decrypt(integration.apiKey)
}

export const getSmartleadApiKeyForClient = async (
  organizationId: string,
  clientId?: string | null,
): Promise<string | null> => {
  if (clientId) {
    const client = await clientRepo.findById(organizationId, clientId)
    if (client?.smartleadApiKey && client.smartleadIsActive) {
      return decrypt(client.smartleadApiKey)
    }
  }

  return getDecryptedIntegrationKey(organizationId, 'smartlead')
}
