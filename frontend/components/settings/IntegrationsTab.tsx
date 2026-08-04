'use client'

import { useState } from 'react'
import Image from 'next/image'
import { ExternalLink, Server } from 'lucide-react'
import {
  CONTABO_CONTRACT_PERIODS,
  CONTABO_MAIL_SERVER_PRODUCTS,
  CONTABO_PRODUCT_DETAILS,
  CONTABO_REGION_DETAILS,
  CONTABO_REGIONS,
  getAllowedHetznerLocationsForServerType,
  HETZNER_LOCATION_DETAILS,
  HETZNER_LOCATION_IDS,
  isHetznerMailServerType,
  normalizeContaboRegion,
  normalizeHetznerLocationForServerType,
  type HetznerMailServerType,
} from '@shared/types'
import Card from '@/components/ui/card'
import Input from '@/components/ui/input'
import Button from '@/components/ui/button'
import { toast } from 'sonner'
import {
  useIntegrations,
  useCreateIntegration,
  useUpdateIntegration,
  useDeleteIntegration,
  useVerifyIntegration,
} from '@/hooks/api/useSettings'
import {
  useInfrastructureProviders,
  useUpsertInfrastructureProvider,
  useVerifyInfrastructureProvider,
  type InfrastructureProvider,
} from '@/hooks/api/useInfrastructure'
import { IntegrationProvider, Integration } from '@shared/types/src'

interface IntegrationCardProps {
  provider: IntegrationProvider
  title: string
  description: string
  integration?: Integration
  onConnect: (apiKey: string) => void
  onDisconnect: () => void
  onVerify: () => void
  isConnecting: boolean
  isDisconnecting: boolean
  isVerifying: boolean
}

function IntegrationCard({
  title,
  description,
  integration,
  onConnect,
  onDisconnect,
  onVerify,
  isConnecting,
  isDisconnecting,
  isVerifying,
}: IntegrationCardProps) {
  const [apiKey, setApiKey] = useState('')
  const [showInput, setShowInput] = useState(false)
  const isConnected = !!integration?.isActive

  const handleConnect = () => {
    if (!apiKey.trim()) {
      toast.error('Please enter an API key')
      return
    }
    onConnect(apiKey)
    setApiKey('')
    setShowInput(false)
  }

  return (
    <div className="border border-border rounded-lg p-4">
      <div className="flex items-start justify-between mb-4">
        <div>
          <h4 className="text-lg font-semibold text-foreground">{title}</h4>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <span
          className={`flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded-full ${
            isConnected
              ? 'bg-green-100 text-green-700'
              : 'bg-muted text-muted-foreground'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isConnected ? 'bg-green-500' : 'bg-muted-foreground'
            }`}
          />
          {isConnected ? 'Connected' : 'Not Connected'}
        </span>
      </div>

      {isConnected ? (
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              API Key
            </label>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value="••••••••••••••••••••••••••"
                disabled
                className="flex-1 px-4 py-2 border border-border rounded-lg text-sm text-muted-foreground bg-muted"
              />
            </div>
          </div>
          {integration?.lastVerifiedAt && (
            <p className="text-xs text-muted-foreground">
              Last verified:{' '}
              {new Date(integration.lastVerifiedAt).toLocaleString()}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onVerify}
              disabled={isVerifying}
            >
              {isVerifying ? 'Testing...' : 'Test Connection'}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={onDisconnect}
              disabled={isDisconnecting}
            >
              {isDisconnecting ? 'Disconnecting...' : 'Disconnect'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {showInput ? (
            <>
              <Input
                label="API Key"
                type="password"
                placeholder={`Enter your ${title} API key...`}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={handleConnect}
                  disabled={isConnecting}
                >
                  {isConnecting ? 'Connecting...' : 'Connect'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShowInput(false)
                    setApiKey('')
                  }}
                >
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <Button size="sm" onClick={() => setShowInput(true)}>
              Connect
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

const parseProviderString = (
  provider: InfrastructureProvider | undefined,
  key: string,
  fallback: string,
) => {
  const value = provider?.config?.[key]
  return typeof value === 'string' && value.trim() ? value : fallback
}

const isEnvironmentProvider = (provider: InfrastructureProvider | undefined) =>
  provider?.source === 'environment'

const providerStatusLabel = (
  isLoading: boolean,
  isConnected: boolean,
  isEnvironmentBacked: boolean,
) => {
  if (isLoading) return 'Checking...'
  if (!isConnected) return 'Not Connected'
  return isEnvironmentBacked ? 'Coolify Env' : 'Connected'
}

const parseProviderSshKeys = (provider: InfrastructureProvider | undefined) => {
  const value = provider?.config?.defaultSshKeyIds
  if (!Array.isArray(value)) return ''
  return value
    .filter(
      (item): item is string | number =>
        (typeof item === 'string' && item.trim().length > 0) ||
        (typeof item === 'number' && Number.isFinite(item)),
    )
    .join(', ')
}

const parseSshKeyIds = (value: string) =>
  value
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => (/^\d+$/.test(item) ? Number(item) : item))

const normalizeHetznerServerType = (value: string): HetznerMailServerType =>
  isHetznerMailServerType(value) ? value : 'cax11'

function HetznerProviderCard() {
  const { data: providers, isLoading } = useInfrastructureProviders()
  const upsertProvider = useUpsertInfrastructureProvider()
  const verifyProvider = useVerifyInfrastructureProvider()
  const provider =
    providers?.find((item) => item.provider === 'hetzner' && item.isActive) ??
    providers?.find((item) => item.provider === 'hetzner')
  const [apiKey, setApiKey] = useState('')
  const [defaultLocation, setDefaultLocation] = useState('hel1')
  const [defaultServerType, setDefaultServerType] = useState('cax11')
  const [defaultSshKeyIds, setDefaultSshKeyIds] = useState('')
  const [editedFields, setEditedFields] = useState<Record<string, boolean>>({})
  const isConnected = Boolean(provider?.isActive && provider?.hasApiKey)
  const isEnvironmentBacked = isEnvironmentProvider(provider)
  const defaultServerTypeValue = normalizeHetznerServerType(
    editedFields.defaultServerType
      ? defaultServerType
      : parseProviderString(provider, 'defaultServerType', 'cax11'),
  )
  const defaultLocationValue = normalizeHetznerLocationForServerType(
    defaultServerTypeValue,
    editedFields.defaultLocation
      ? defaultLocation
      : parseProviderString(provider, 'defaultLocation', 'hel1'),
  )
  const allowedLocationIds =
    getAllowedHetznerLocationsForServerType(defaultServerTypeValue)
  const defaultSshKeyIdsValue = editedFields.defaultSshKeyIds
    ? defaultSshKeyIds
    : parseProviderSshKeys(provider)

  const handleSave = () => {
    if (!apiKey.trim() && !provider?.hasApiKey) {
      toast.error('Enter a Hetzner API token')
      return
    }

    upsertProvider.mutate(
      {
        provider: 'hetzner',
        name: 'default',
        apiKey: apiKey.trim() || undefined,
        isActive: true,
        config: {
          defaultLocation: defaultLocationValue,
          defaultServerType: defaultServerTypeValue,
          defaultImage: 'ubuntu-24.04',
          defaultSshKeyIds: parseSshKeyIds(defaultSshKeyIdsValue),
        },
      },
      {
        onSuccess: () => {
          toast.success('Hetzner API settings saved')
          setApiKey('')
          setEditedFields({})
        },
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Failed to save Hetzner settings',
          )
        },
      },
    )
  }

  const handleVerify = () => {
    if (!provider?.id) {
      toast.error('Save a Hetzner API token first')
      return
    }

    verifyProvider.mutate(provider.id, {
      onSuccess: (result) => {
        if (result.valid) {
          toast.success(result.message || 'Hetzner API token verified')
        } else {
          toast.error(
            result.error || result.message || 'Hetzner verification failed',
          )
        }
      },
      onError: (error) => {
        toast.error(
          error instanceof Error
            ? error.message
            : 'Hetzner verification failed',
        )
      },
    })
  }

  const handleDisable = () => {
    if (!provider?.id) return

    upsertProvider.mutate(
      {
        provider: 'hetzner',
        name: provider.name,
        isActive: false,
      },
      {
        onSuccess: () => toast.success('Hetzner provider disabled'),
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Failed to disable Hetzner provider',
          )
        },
      },
    )
  }

  return (
    <Card title="Infrastructure Providers">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Connect Hetzner Cloud so SMTPInfra can create mail-ready servers,
          apply the required firewall rules, and publish platform DNS.
        </p>

        <div className="rounded-lg border border-border p-4">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Image
                src="/hetzner-logo.svg"
                alt="Hetzner"
                width={40}
                height={40}
                className="h-10 w-10 rounded-md"
              />
              <div>
                <h4 className="text-lg font-semibold text-foreground">
                  Hetzner Cloud
                </h4>
                <p className="text-sm text-muted-foreground">
                  Use a project API token with Read & Write scope.
                </p>
                <a
                  href="https://docs.hetzner.com/cloud/api/getting-started/generating-api-token/"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  Hetzner token guide
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
            <span
              className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium ${
                isConnected
                  ? 'bg-green-100 text-green-700'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isConnected ? 'bg-green-500' : 'bg-muted-foreground'
                }`}
              />
              {providerStatusLabel(isLoading, isConnected, isEnvironmentBacked)}
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label={provider?.hasApiKey ? 'Replace API Token' : 'API Token'}
              type="password"
              placeholder={
                isEnvironmentBacked
                  ? 'Managed by Coolify env'
                  : provider?.hasApiKey
                    ? 'Leave blank to keep the current token'
                    : 'Paste Hetzner API token'
              }
              disabled={isEnvironmentBacked}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <Input
              label="Default SSH Key IDs"
              placeholder="1234567, 9876543"
              disabled={isEnvironmentBacked}
              value={defaultSshKeyIdsValue}
              onChange={(event) => {
                setDefaultSshKeyIds(event.target.value)
                setEditedFields((current) => ({
                  ...current,
                  defaultSshKeyIds: true,
                }))
              }}
            />
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                Default Location
              </label>
              <select
                value={defaultLocationValue}
                disabled={isEnvironmentBacked}
                onChange={(event) => {
                  setDefaultLocation(event.target.value)
                  setEditedFields((current) => ({
                    ...current,
                    defaultLocation: true,
                  }))
                }}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
              >
                {HETZNER_LOCATION_IDS.map((locationId) => {
                  const location = HETZNER_LOCATION_DETAILS[locationId]
                  return (
                    <option
                      key={locationId}
                      value={locationId}
                      disabled={!allowedLocationIds.includes(locationId)}
                    >
                      {location.name}
                    </option>
                  )
                })}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                {defaultServerTypeValue === 'cax11'
                  ? 'CAX11 is limited to Nuremberg, Falkenstein, and Helsinki.'
                  : 'CX33 can use the current supported Hetzner locations.'}
              </p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                Default Server Type
              </label>
              <select
                value={defaultServerTypeValue}
                disabled={isEnvironmentBacked}
                onChange={(event) => {
                  const nextServerType = normalizeHetznerServerType(
                    event.target.value,
                  )
                  setDefaultServerType(nextServerType)
                  setDefaultLocation((current) =>
                    normalizeHetznerLocationForServerType(
                      nextServerType,
                      editedFields.defaultLocation ? current : defaultLocationValue,
                    ),
                  )
                  setEditedFields((current) => ({
                    ...current,
                    defaultServerType: true,
                    defaultLocation: true,
                  }))
                }}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
              >
                <option value="cax11">CAX11</option>
                <option value="cx33">CX33</option>
              </select>
            </div>
          </div>

          {isEnvironmentBacked && (
            <p className="mt-3 text-xs text-muted-foreground">
              Loaded from backend environment variables. Manage this credential
              in Coolify.
            </p>
          )}

          {provider?.lastVerifiedAt && (
            <p className="mt-3 text-xs text-muted-foreground">
              Last verified:{' '}
              {new Date(provider.lastVerifiedAt).toLocaleString()}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={handleSave}
              disabled={isEnvironmentBacked || upsertProvider.isPending}
            >
              {upsertProvider.isPending ? 'Saving...' : 'Save Hetzner'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleVerify}
              disabled={!provider?.id || verifyProvider.isPending}
            >
              {verifyProvider.isPending ? 'Testing...' : 'Test Connection'}
            </Button>
            {isConnected && !isEnvironmentBacked && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDisable}
                disabled={upsertProvider.isPending}
              >
                Disable
              </Button>
            )}
          </div>
        </div>
      </div>
    </Card>
  )
}

function ContaboProviderCard() {
  const { data: providers, isLoading } = useInfrastructureProviders()
  const upsertProvider = useUpsertInfrastructureProvider()
  const verifyProvider = useVerifyInfrastructureProvider()
  const provider =
    providers?.find((item) => item.provider === 'contabo' && item.isActive) ??
    providers?.find((item) => item.provider === 'contabo')

  // Contabo authenticates with an OAuth2 password grant, so it needs four
  // values rather than the single token every other provider here uses.
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [apiUser, setApiUser] = useState('')
  const [apiPassword, setApiPassword] = useState('')
  const [defaultProductId, setDefaultProductId] = useState('V153')
  const [defaultRegion, setDefaultRegion] = useState('US-east')
  const [defaultPeriod, setDefaultPeriod] = useState('1')
  const [defaultSshKeyIds, setDefaultSshKeyIds] = useState('')
  const [editedFields, setEditedFields] = useState<Record<string, boolean>>({})

  const isConnected = Boolean(provider?.isActive && provider?.hasApiKey)
  const isEnvironmentBacked = isEnvironmentProvider(provider)

  const productValue = editedFields.defaultProductId
    ? defaultProductId
    : parseProviderString(provider, 'defaultProductId', 'V153')
  const regionValue = normalizeContaboRegion(
    editedFields.defaultRegion
      ? defaultRegion
      : parseProviderString(provider, 'defaultRegion', 'US-east'),
  )
  const periodValue = editedFields.defaultPeriod
    ? defaultPeriod
    : parseProviderString(provider, 'defaultPeriod', '1')
  const sshKeyIdsValue = editedFields.defaultSshKeyIds
    ? defaultSshKeyIds
    : parseProviderSshKeys(provider)

  const hasAllNewCredentials =
    clientId.trim() && clientSecret.trim() && apiUser.trim() && apiPassword.trim()

  const handleSave = () => {
    if (!hasAllNewCredentials && !provider?.hasApiKey) {
      toast.error(
        'Enter the Contabo client ID, client secret, API user, and API password',
      )
      return
    }

    upsertProvider.mutate(
      {
        provider: 'contabo',
        name: 'default',
        clientId: clientId.trim() || undefined,
        clientSecret: clientSecret.trim() || undefined,
        apiUser: apiUser.trim() || undefined,
        apiPassword: apiPassword.trim() || undefined,
        isActive: true,
        config: {
          defaultProductId: productValue,
          defaultRegion: regionValue,
          defaultPeriod: Number(periodValue) || 1,
          defaultSshKeyIds: parseSshKeyIds(sshKeyIdsValue),
        },
      },
      {
        onSuccess: () => {
          toast.success('Contabo API settings saved')
          setClientId('')
          setClientSecret('')
          setApiUser('')
          setApiPassword('')
          setEditedFields({})
        },
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Failed to save Contabo settings',
          )
        },
      },
    )
  }

  const handleVerify = () => {
    if (!provider?.id) {
      toast.error('Save Contabo credentials first')
      return
    }

    verifyProvider.mutate(provider.id, {
      onSuccess: (result) => {
        if (result.valid) {
          toast.success(result.message || 'Contabo credentials verified')
        } else {
          toast.error(
            result.error || result.message || 'Contabo verification failed',
          )
        }
      },
      onError: (error) => {
        toast.error(
          error instanceof Error ? error.message : 'Contabo verification failed',
        )
      },
    })
  }

  const handleDisable = () => {
    if (!provider?.id) return

    upsertProvider.mutate(
      {
        provider: 'contabo',
        name: provider.name,
        isActive: false,
      },
      {
        onSuccess: () => toast.success('Contabo provider disabled'),
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Failed to disable Contabo provider',
          )
        },
      },
    )
  }

  const credentialPlaceholder = (label: string) =>
    isEnvironmentBacked
      ? 'Managed by Coolify env'
      : provider?.hasApiKey
        ? 'Leave blank to keep current'
        : label

  return (
    <Card title="Contabo VPS">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Connect Contabo so SMTPInfra can purchase mail-ready servers. Unlike
          Hetzner, Contabo instances are prepaid for a fixed term and are not
          refundable.
        </p>

        <div className="rounded-lg border border-border p-4">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span
                className="flex h-10 w-10 items-center justify-center rounded-md"
                style={{ backgroundColor: '#0a9d4f' }}
              >
                <Server className="h-5 w-5 text-white" />
              </span>
              <div>
                <h4 className="text-lg font-semibold text-foreground">
                  Contabo
                </h4>
                <p className="text-sm text-muted-foreground">
                  Create an API credential in the Customer Control Panel, then
                  set an API password.
                </p>
                <a
                  href="https://api.contabo.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  Contabo API guide
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
            <span
              className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium ${
                isConnected
                  ? 'bg-green-100 text-green-700'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isConnected ? 'bg-green-500' : 'bg-muted-foreground'
                }`}
              />
              {providerStatusLabel(isLoading, isConnected, isEnvironmentBacked)}
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label={provider?.hasApiKey ? 'Replace Client ID' : 'Client ID'}
              placeholder={credentialPlaceholder('Paste Contabo client ID')}
              disabled={isEnvironmentBacked}
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
            />
            <Input
              label={
                provider?.hasApiKey ? 'Replace Client Secret' : 'Client Secret'
              }
              type="password"
              placeholder={credentialPlaceholder('Paste Contabo client secret')}
              disabled={isEnvironmentBacked}
              value={clientSecret}
              onChange={(event) => setClientSecret(event.target.value)}
            />
            <Input
              label={provider?.hasApiKey ? 'Replace API User' : 'API User'}
              placeholder={credentialPlaceholder('you@example.com')}
              disabled={isEnvironmentBacked}
              value={apiUser}
              onChange={(event) => setApiUser(event.target.value)}
            />
            <Input
              label={
                provider?.hasApiKey ? 'Replace API Password' : 'API Password'
              }
              type="password"
              placeholder={credentialPlaceholder('Paste Contabo API password')}
              disabled={isEnvironmentBacked}
              value={apiPassword}
              onChange={(event) => setApiPassword(event.target.value)}
            />
            <Input
              label="Default SSH Secret IDs"
              placeholder="1, 2"
              disabled={isEnvironmentBacked}
              value={sshKeyIdsValue}
              onChange={(event) => {
                setDefaultSshKeyIds(event.target.value)
                setEditedFields((current) => ({
                  ...current,
                  defaultSshKeyIds: true,
                }))
              }}
            />
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                Default Product
              </label>
              <select
                value={productValue}
                disabled={isEnvironmentBacked}
                onChange={(event) => {
                  setDefaultProductId(event.target.value)
                  setEditedFields((current) => ({
                    ...current,
                    defaultProductId: true,
                  }))
                }}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
              >
                {CONTABO_MAIL_SERVER_PRODUCTS.map((productId) => (
                  <option key={productId} value={productId}>
                    {CONTABO_PRODUCT_DETAILS[productId].name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                Contabo publishes no product catalogue API; verify the ID on their site.
              </p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                Default Region
              </label>
              <select
                value={regionValue}
                disabled={isEnvironmentBacked}
                onChange={(event) => {
                  setDefaultRegion(event.target.value)
                  setEditedFields((current) => ({
                    ...current,
                    defaultRegion: true,
                  }))
                }}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
              >
                {CONTABO_REGIONS.map((regionId) => (
                  <option key={regionId} value={regionId}>
                    {CONTABO_REGION_DETAILS[regionId].name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">
                Default Contract Term
              </label>
              <select
                value={periodValue}
                disabled={isEnvironmentBacked}
                onChange={(event) => {
                  setDefaultPeriod(event.target.value)
                  setEditedFields((current) => ({
                    ...current,
                    defaultPeriod: true,
                  }))
                }}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-primary"
              >
                {CONTABO_CONTRACT_PERIODS.map((period) => (
                  <option key={period} value={String(period)}>
                    {period} month{period === 1 ? '' : 's'}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">
                Prepaid and non-refundable. Longer terms cost less per month.
              </p>
            </div>
          </div>

          {isEnvironmentBacked && (
            <p className="mt-3 text-xs text-muted-foreground">
              Loaded from backend environment variables. Manage this credential
              in Coolify.
            </p>
          )}

          {provider?.lastVerifiedAt && (
            <p className="mt-3 text-xs text-muted-foreground">
              Last verified:{' '}
              {new Date(provider.lastVerifiedAt).toLocaleString()}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={handleSave}
              disabled={isEnvironmentBacked || upsertProvider.isPending}
            >
              {upsertProvider.isPending ? 'Saving...' : 'Save Contabo'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleVerify}
              disabled={!provider?.id || verifyProvider.isPending}
            >
              {verifyProvider.isPending ? 'Testing...' : 'Test Connection'}
            </Button>
            {isConnected && !isEnvironmentBacked && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDisable}
                disabled={upsertProvider.isPending}
              >
                Disable
              </Button>
            )}
          </div>
        </div>
      </div>
    </Card>
  )
}

function CloudflareProviderCard() {
  const { data: providers, isLoading } = useInfrastructureProviders()
  const upsertProvider = useUpsertInfrastructureProvider()
  const verifyProvider = useVerifyInfrastructureProvider()
  const provider =
    providers?.find(
      (item) => item.provider === 'cloudflare' && item.isActive,
    ) ?? providers?.find((item) => item.provider === 'cloudflare')
  const [apiKey, setApiKey] = useState('')
  const [accountId, setAccountId] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [zoneName, setZoneName] = useState('smtpinfra.com')
  const [ttl, setTtl] = useState('300')
  const [editedFields, setEditedFields] = useState<Record<string, boolean>>({})
  const isConnected = Boolean(provider?.isActive && provider?.hasApiKey)
  const isEnvironmentBacked = isEnvironmentProvider(provider)
  const configuredTtl = provider?.config?.ttl
  const accountIdValue = editedFields.accountId
    ? accountId
    : parseProviderString(provider, 'accountId', '')
  const zoneIdValue = editedFields.zoneId
    ? zoneId
    : parseProviderString(provider, 'zoneId', '')
  const zoneNameValue = editedFields.zoneName
    ? zoneName
    : parseProviderString(provider, 'zoneName', 'smtpinfra.com')
  const ttlValue = editedFields.ttl
    ? ttl
    : typeof configuredTtl === 'number' || typeof configuredTtl === 'string'
      ? String(configuredTtl)
      : '300'

  const handleSave = () => {
    if (!apiKey.trim() && !provider?.hasApiKey) {
      toast.error('Enter a Cloudflare API token')
      return
    }

    upsertProvider.mutate(
      {
        provider: 'cloudflare',
        name: 'default',
        apiKey: apiKey.trim() || undefined,
        isActive: true,
        config: {
          accountId: accountIdValue.trim() || undefined,
          zoneId: zoneIdValue.trim() || undefined,
          zoneName: zoneNameValue.trim() || 'smtpinfra.com',
          ttl: Number(ttlValue) || 300,
        },
      },
      {
        onSuccess: () => {
          toast.success('Cloudflare DNS settings saved')
          setApiKey('')
          setEditedFields({})
        },
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Failed to save Cloudflare settings',
          )
        },
      },
    )
  }

  const handleVerify = () => {
    if (!provider?.id) {
      toast.error('Save a Cloudflare API token first')
      return
    }

    verifyProvider.mutate(provider.id, {
      onSuccess: (result) => {
        if (result.valid) {
          toast.success(result.message || 'Cloudflare API token verified')
        } else {
          toast.error(
            result.error || result.message || 'Cloudflare verification failed',
          )
        }
      },
      onError: (error) => {
        toast.error(
          error instanceof Error
            ? error.message
            : 'Cloudflare verification failed',
        )
      },
    })
  }

  const handleDisable = () => {
    if (!provider?.id) return

    upsertProvider.mutate(
      {
        provider: 'cloudflare',
        name: provider.name,
        isActive: false,
      },
      {
        onSuccess: () => toast.success('Cloudflare provider disabled'),
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Failed to disable Cloudflare provider',
          )
        },
      },
    )
  }

  return (
    <Card title="Cloudflare DNS">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">
              Create DNS-only A records for mail hostnames and nameserver
              hostnames in the SMTPInfra parent zone.
            </p>
            <a
              href="https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/"
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              Cloudflare DNS records
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
          <span
            className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium ${
              isConnected
                ? 'bg-green-100 text-green-700'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isConnected ? 'bg-green-500' : 'bg-muted-foreground'
              }`}
            />
            {providerStatusLabel(isLoading, isConnected, isEnvironmentBacked)}
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Input
            label={provider?.hasApiKey ? 'Replace API Token' : 'API Token'}
            type="password"
            placeholder={
              isEnvironmentBacked
                ? 'Managed by Coolify env'
                : provider?.hasApiKey
                  ? 'Leave blank to keep the current token'
                  : 'Cloudflare API token'
            }
            disabled={isEnvironmentBacked}
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
          />
          <Input
            label="Account ID"
            placeholder="Cloudflare account ID"
            disabled={isEnvironmentBacked}
            value={accountIdValue}
            onChange={(event) => {
              setAccountId(event.target.value)
              setEditedFields((current) => ({
                ...current,
                accountId: true,
              }))
            }}
          />
          <Input
            label="Zone ID"
            placeholder="Optional when zone name is set"
            disabled={isEnvironmentBacked}
            value={zoneIdValue}
            onChange={(event) => {
              setZoneId(event.target.value)
              setEditedFields((current) => ({
                ...current,
                zoneId: true,
              }))
            }}
          />
          <Input
            label="Zone Name"
            placeholder="smtpinfra.com"
            disabled={isEnvironmentBacked}
            value={zoneNameValue}
            onChange={(event) => {
              setZoneName(event.target.value)
              setEditedFields((current) => ({
                ...current,
                zoneName: true,
              }))
            }}
          />
          <Input
            label="TTL"
            placeholder="300"
            disabled={isEnvironmentBacked}
            value={ttlValue}
            onChange={(event) => {
              setTtl(event.target.value)
              setEditedFields((current) => ({
                ...current,
                ttl: true,
              }))
            }}
          />
        </div>

        {isEnvironmentBacked && (
          <p className="text-xs text-muted-foreground">
            Loaded from backend environment variables. Manage this credential in
            Coolify.
          </p>
        )}

        {provider?.lastVerifiedAt && (
          <p className="text-xs text-muted-foreground">
            Last verified: {new Date(provider.lastVerifiedAt).toLocaleString()}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={handleSave}
            disabled={isEnvironmentBacked || upsertProvider.isPending}
          >
            {upsertProvider.isPending ? 'Saving...' : 'Save Cloudflare'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleVerify}
            disabled={!provider?.id || verifyProvider.isPending}
          >
            {verifyProvider.isPending ? 'Testing...' : 'Test Connection'}
          </Button>
          {isConnected && !isEnvironmentBacked && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleDisable}
              disabled={upsertProvider.isPending}
            >
              Disable
            </Button>
          )}
        </div>
      </div>
    </Card>
  )
}

function PorkbunProviderCard() {
  const { data: providers, isLoading } = useInfrastructureProviders()
  const upsertProvider = useUpsertInfrastructureProvider()
  const verifyProvider = useVerifyInfrastructureProvider()
  const provider =
    providers?.find((item) => item.provider === 'porkbun' && item.isActive) ??
    providers?.find((item) => item.provider === 'porkbun')
  const [apiKey, setApiKey] = useState('')
  const [secretApiKey, setSecretApiKey] = useState('')
  const [domain, setDomain] = useState('smtpinfra.com')
  const [domainEdited, setDomainEdited] = useState(false)
  const isConnected = Boolean(provider?.isActive && provider?.hasApiKey)
  const isEnvironmentBacked = isEnvironmentProvider(provider)
  const domainValue = domainEdited
    ? domain
    : parseProviderString(provider, 'domain', 'smtpinfra.com')

  const handleSave = () => {
    if ((!apiKey.trim() || !secretApiKey.trim()) && !provider?.hasApiKey) {
      toast.error('Enter Porkbun API key and secret API key')
      return
    }

    upsertProvider.mutate(
      {
        provider: 'porkbun',
        name: 'default',
        apiKey: apiKey.trim() || undefined,
        secretApiKey: secretApiKey.trim() || undefined,
        isActive: true,
        config: {
          domain: domainValue.trim() || 'smtpinfra.com',
        },
      },
      {
        onSuccess: () => {
          toast.success('Porkbun registrar settings saved')
          setApiKey('')
          setSecretApiKey('')
          setDomainEdited(false)
        },
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Failed to save Porkbun settings',
          )
        },
      },
    )
  }

  const handleVerify = () => {
    if (!provider?.id) {
      toast.error('Save Porkbun credentials first')
      return
    }

    verifyProvider.mutate(provider.id, {
      onSuccess: (result) => {
        if (result.valid) {
          toast.success(result.message || 'Porkbun credentials verified')
        } else {
          toast.error(
            result.error || result.message || 'Porkbun verification failed',
          )
        }
      },
      onError: (error) => {
        toast.error(
          error instanceof Error
            ? error.message
            : 'Porkbun verification failed',
        )
      },
    })
  }

  const handleDisable = () => {
    if (!provider?.id) return

    upsertProvider.mutate(
      {
        provider: 'porkbun',
        name: provider.name,
        isActive: false,
      },
      {
        onSuccess: () => toast.success('Porkbun provider disabled'),
        onError: (error) => {
          toast.error(
            error instanceof Error
              ? error.message
              : 'Failed to disable Porkbun provider',
          )
        },
      },
    )
  }

  return (
    <Card title="Porkbun Registrar">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">
              Create and update registrar glue records for the nameserver
              hostnames created during Hetzner launch.
            </p>
            <a
              href="https://kb.porkbun.com/article/112-how-to-host-your-own-nameservers-with-glue-records"
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              Porkbun glue records
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
          <span
            className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium ${
              isConnected
                ? 'bg-green-100 text-green-700'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isConnected ? 'bg-green-500' : 'bg-muted-foreground'
              }`}
            />
            {providerStatusLabel(isLoading, isConnected, isEnvironmentBacked)}
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Input
            label={provider?.hasApiKey ? 'Replace API Key' : 'API Key'}
            type="password"
            placeholder={
              isEnvironmentBacked
                ? 'Managed by Coolify env'
                : provider?.hasApiKey
                  ? 'Leave blank to keep the current key'
                  : 'Porkbun API key'
            }
            disabled={isEnvironmentBacked}
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
          />
          <Input
            label={
              provider?.hasApiKey ? 'Replace Secret API Key' : 'Secret API Key'
            }
            type="password"
            placeholder={
              isEnvironmentBacked
                ? 'Managed by Coolify env'
                : provider?.hasApiKey
                  ? 'Leave blank to keep the current secret'
                  : 'Porkbun secret API key'
            }
            disabled={isEnvironmentBacked}
            value={secretApiKey}
            onChange={(event) => setSecretApiKey(event.target.value)}
          />
          <Input
            label="Registrar Domain"
            placeholder="smtpinfra.com"
            disabled={isEnvironmentBacked}
            value={domainValue}
            onChange={(event) => {
              setDomain(event.target.value)
              setDomainEdited(true)
            }}
          />
        </div>

        {isEnvironmentBacked && (
          <p className="text-xs text-muted-foreground">
            Loaded from backend environment variables. Manage this credential in
            Coolify.
          </p>
        )}

        {provider?.lastVerifiedAt && (
          <p className="text-xs text-muted-foreground">
            Last verified: {new Date(provider.lastVerifiedAt).toLocaleString()}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={handleSave}
            disabled={isEnvironmentBacked || upsertProvider.isPending}
          >
            {upsertProvider.isPending ? 'Saving...' : 'Save Porkbun'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleVerify}
            disabled={!provider?.id || verifyProvider.isPending}
          >
            {verifyProvider.isPending ? 'Testing...' : 'Test Connection'}
          </Button>
          {isConnected && !isEnvironmentBacked && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleDisable}
              disabled={upsertProvider.isPending}
            >
              Disable
            </Button>
          )}
        </div>
      </div>
    </Card>
  )
}

export default function IntegrationsTab() {
  const { data: integrations, isLoading } = useIntegrations()
  const createIntegration = useCreateIntegration()
  const updateIntegration = useUpdateIntegration()
  const deleteIntegration = useDeleteIntegration()
  const verifyIntegration = useVerifyIntegration()

  const [actionProvider, setActionProvider] =
    useState<IntegrationProvider | null>(null)

  const getIntegration = (provider: IntegrationProvider) =>
    integrations?.find((i) => i.provider === provider)

  const handleConnect = async (
    provider: IntegrationProvider,
    apiKey: string,
  ) => {
    setActionProvider(provider)
    const existing = getIntegration(provider)

    if (existing) {
      updateIntegration.mutate(
        { provider, apiKey, isActive: true },
        {
          onSuccess: () => {
            toast.success(`${provider} connected successfully`)
            setActionProvider(null)
          },
          onError: () => {
            toast.error(`Failed to connect ${provider}`)
            setActionProvider(null)
          },
        },
      )
    } else {
      createIntegration.mutate(
        { provider, apiKey },
        {
          onSuccess: () => {
            toast.success(`${provider} connected successfully`)
            setActionProvider(null)
          },
          onError: () => {
            toast.error(`Failed to connect ${provider}`)
            setActionProvider(null)
          },
        },
      )
    }
  }

  const handleDisconnect = async (provider: IntegrationProvider) => {
    setActionProvider(provider)
    deleteIntegration.mutate(provider, {
      onSuccess: () => {
        toast.success(`${provider} disconnected`)
        setActionProvider(null)
      },
      onError: () => {
        toast.error(`Failed to disconnect ${provider}`)
        setActionProvider(null)
      },
    })
  }

  const handleVerify = async (provider: IntegrationProvider) => {
    setActionProvider(provider)
    verifyIntegration.mutate(provider, {
      onSuccess: (result) => {
        if (result.success) {
          toast.success(result.message)
        } else {
          toast.error(result.message)
        }
        setActionProvider(null)
      },
      onError: () => {
        toast.error(`Failed to verify ${provider}`)
        setActionProvider(null)
      },
    })
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Card title="Warmup Services">
          <div className="text-center py-8 text-muted-foreground">
            Loading integrations...
          </div>
        </Card>
        <HetznerProviderCard />
        <ContaboProviderCard />
        <CloudflareProviderCard />
        <PorkbunProviderCard />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card title="Warmup Services">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Connect your warmup service accounts to sync inbox warmup data.
          </p>

          <div className="space-y-4">
            <IntegrationCard
              provider="instantly"
              title="Instantly"
              description="Email warmup and outreach automation platform"
              integration={getIntegration('instantly')}
              onConnect={(apiKey) => handleConnect('instantly', apiKey)}
              onDisconnect={() => handleDisconnect('instantly')}
              onVerify={() => handleVerify('instantly')}
              isConnecting={
                actionProvider === 'instantly' &&
                (createIntegration.isPending || updateIntegration.isPending)
              }
              isDisconnecting={
                actionProvider === 'instantly' && deleteIntegration.isPending
              }
              isVerifying={
                actionProvider === 'instantly' && verifyIntegration.isPending
              }
            />

            <IntegrationCard
              provider="smartlead"
              title="Smartlead"
              description="Cold email automation with unlimited sender accounts"
              integration={getIntegration('smartlead')}
              onConnect={(apiKey) => handleConnect('smartlead', apiKey)}
              onDisconnect={() => handleDisconnect('smartlead')}
              onVerify={() => handleVerify('smartlead')}
              isConnecting={
                actionProvider === 'smartlead' &&
                (createIntegration.isPending || updateIntegration.isPending)
              }
              isDisconnecting={
                actionProvider === 'smartlead' && deleteIntegration.isPending
              }
              isVerifying={
                actionProvider === 'smartlead' && verifyIntegration.isPending
              }
            />
          </div>
        </div>
      </Card>

      <HetznerProviderCard />
      <ContaboProviderCard />
      <CloudflareProviderCard />
      <PorkbunProviderCard />
    </div>
  )
}
