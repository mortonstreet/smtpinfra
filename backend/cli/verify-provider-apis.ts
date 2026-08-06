import dotenv from 'dotenv'
import * as contabo from '@/integrations/contabo.integration'
import * as ovhcloud from '@/integrations/ovhcloud.integration'
import * as rarecloud from '@/integrations/rarecloud.integration'
import * as vultr from '@/integrations/vultr.integration'
import { derivePublicSshKeyFromPrivateKey } from '@/lib/ssh-keys'

dotenv.config()
dotenv.config({ path: '../frontend/.env.local', override: false })

type CheckStatus = 'ok' | 'failed' | 'missing'

type CheckResult = {
  name: string
  status: CheckStatus
  detail: string
}

const firstNonBlank = (...values: Array<string | undefined>) => {
  for (const value of values) {
    const trimmed = value?.trim()
    if (trimmed) return trimmed
  }

  return undefined
}

const parseCsvList = (value?: string) =>
  value
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean) ?? []

const parsePositiveInt = (value?: string) => {
  if (!value?.trim()) return undefined
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

async function runCheck(
  name: string,
  envNames: string[],
  check: () => Promise<string>,
): Promise<CheckResult> {
  try {
    const missing = envNames.filter((envName) => !process.env[envName]?.trim())
    if (missing.length > 0) {
      return {
        name,
        status: 'missing',
        detail: `missing ${missing.join(', ')}`,
      }
    }

    return {
      name,
      status: 'ok',
      detail: await check(),
    }
  } catch (error) {
    return {
      name,
      status: 'failed',
      detail: error instanceof Error ? error.message : 'verification failed',
    }
  }
}

async function verifyLogoDev() {
  const token = firstNonBlank(
    process.env.NEXT_PUBLIC_LOGO_DEV_TOKEN,
    process.env.LOGO_DEV_TOKEN,
  )
  if (!token) {
    return {
      name: 'Logo.dev',
      status: 'missing' as const,
      detail: 'missing NEXT_PUBLIC_LOGO_DEV_TOKEN or LOGO_DEV_TOKEN',
    }
  }

  const url = new URL('https://img.logo.dev/vultr.com')
  url.searchParams.set('token', token)
  url.searchParams.set('size', '64')
  url.searchParams.set('format', 'png')
  url.searchParams.set('fallback', 'monogram')

  const response = await fetch(url, { method: 'GET' })
  if (!response.ok) {
    throw new Error(`Logo.dev returned HTTP ${response.status}`)
  }

  return {
    name: 'Logo.dev',
    status: 'ok' as const,
    detail: response.headers.get('content-type') || 'logo response ok',
  }
}

async function verifyOvhcloud() {
  const credentials = {
    applicationKey: firstNonBlank(
      process.env.OVHCLOUD_APPLICATION_KEY,
      process.env.OVH_APP_KEY,
    )!,
    applicationSecret: firstNonBlank(
      process.env.OVHCLOUD_APPLICATION_SECRET,
      process.env.OVH_APP_SECRET,
    )!,
    consumerKey: firstNonBlank(
      process.env.OVHCLOUD_CONSUMER_KEY,
      process.env.OVH_CON_KEY,
    )!,
    endpoint: firstNonBlank(
      process.env.OVHCLOUD_ENDPOINT,
      process.env.OVH_ENDPOINT,
      'ovh-us',
    ),
  }

  const result = await ovhcloud.verifyCredentials(credentials)
  if (!result.valid) {
    throw new Error(result.error || 'OVHcloud credential verification failed')
  }

  const derivedPublicKey = derivePublicSshKeyFromPrivateKey(
    process.env.SSH_PROVISION_PRIVATE_KEY,
  )
  const configuredPublicKeys = parseCsvList(
    firstNonBlank(
      process.env.OVHCLOUD_PROVISION_PUBLIC_KEYS,
      process.env.OVH_PROVISION_PUBLIC_KEYS,
      process.env.SSH_PROVISION_PUBLIC_KEYS,
    ),
  )
  const feasibility = await ovhcloud.assessCloudMailServerFeasibility(
    credentials,
    {
      projectId: firstNonBlank(
        process.env.OVHCLOUD_PROJECT_ID,
        process.env.OVH_PROJECT_ID,
      ),
      region: firstNonBlank(
        process.env.OVHCLOUD_DEFAULT_REGION,
        process.env.OVH_DEFAULT_REGION,
      ),
      flavorId: firstNonBlank(
        process.env.OVHCLOUD_DEFAULT_FLAVOR_ID,
        process.env.OVH_DEFAULT_FLAVOR_ID,
      ),
      imageId: firstNonBlank(
        process.env.OVHCLOUD_DEFAULT_IMAGE_ID,
        process.env.OVH_DEFAULT_IMAGE_ID,
      ),
      sshKeyId: firstNonBlank(
        process.env.OVHCLOUD_DEFAULT_SSH_KEY_ID,
        process.env.OVH_DEFAULT_SSH_KEY_ID,
      ),
      hasProvisionPublicKey:
        configuredPublicKeys.length > 0 || Boolean(derivedPublicKey),
    },
  )
  if (!feasibility.feasible) {
    throw new Error(
      `${result.message || 'OVHcloud API credentials verified'}; Public Cloud feasibility failed: ${feasibility.reason}`,
    )
  }

  return `${result.message || 'OVHcloud API credentials verified'}; Public Cloud preflight ok; region=${feasibility.region}; flavor=${feasibility.flavor?.name || feasibility.flavor?.id}; image=${feasibility.image?.name || feasibility.image?.id}; sshKeyCount=${feasibility.sshKeyCount}; installScriptPath=${feasibility.installScriptPath}`
}

async function main() {
  const checks = await Promise.all([
    verifyLogoDev(),
    runCheck(
      'Contabo',
      [
        process.env.CONTABO_CLIENT_ID?.trim() ? '' : 'CONTABO_CLIENT_ID',
        process.env.CONTABO_CLIENT_SECRET?.trim()
          ? ''
          : 'CONTABO_CLIENT_SECRET',
        process.env.CONTABO_API_USER?.trim() ? '' : 'CONTABO_API_USER',
        process.env.CONTABO_API_PASSWORD?.trim() ? '' : 'CONTABO_API_PASSWORD',
      ].filter(Boolean),
      async () => {
        const credentials = {
          clientId: process.env.CONTABO_CLIENT_ID!,
          clientSecret: process.env.CONTABO_CLIENT_SECRET!,
          apiUser: process.env.CONTABO_API_USER!,
          apiPassword: process.env.CONTABO_API_PASSWORD!,
        }
        const result = await contabo.verifyCredentials(credentials)
        if (!result.valid) {
          throw new Error(result.message || 'Contabo verification failed')
        }
        const image = await contabo.resolveImageId(
          credentials,
          firstNonBlank(process.env.CONTABO_DEFAULT_IMAGE_ID, 'ubuntu-24.04')!,
        )
        const sshKeys = parseCsvList(process.env.CONTABO_DEFAULT_SSH_KEY_IDS)
        const configuredPublicKeys = parseCsvList(
          firstNonBlank(
            process.env.CONTABO_PROVISION_PUBLIC_KEYS,
            process.env.SSH_PROVISION_PUBLIC_KEYS,
          ),
        )
        const derivedPublicKey = derivePublicSshKeyFromPrivateKey(
          process.env.SSH_PROVISION_PRIVATE_KEY,
        )
        const publicKeys =
          sshKeys.length > 0
            ? await contabo.getSshKeyPublicKeys(credentials, sshKeys)
            : {
                publicKeys: [
                  ...configuredPublicKeys,
                  ...(derivedPublicKey ? [derivedPublicKey] : []),
                ],
              }
        if (publicKeys.publicKeys.length === 0) {
          throw new Error(
            'Contabo API credentials are valid, but no SSH keys are configured. Set CONTABO_DEFAULT_SSH_KEY_IDS, CONTABO_PROVISION_PUBLIC_KEYS, SSH_PROVISION_PUBLIC_KEYS, or SSH_PROVISION_PRIVATE_KEY before launching.',
          )
        }

        return `${result.message}; image=${image.name}; sshKeyCount=${publicKeys.publicKeys.length}`
      },
    ),
    runCheck(
      'Vultr',
      [
        firstNonBlank(process.env.VULTR_API_KEY, process.env.VULTR_API_TOKEN)
          ? ''
          : 'VULTR_API_KEY or VULTR_API_TOKEN',
      ].filter(Boolean),
      async () => {
        const result = await vultr.verifyApiKey(
          firstNonBlank(
            process.env.VULTR_API_KEY,
            process.env.VULTR_API_TOKEN,
          )!,
        )
        if (!result.valid) {
          throw new Error(
            result.error || result.message || 'Invalid Vultr API token',
          )
        }
        const apiKey = firstNonBlank(
          process.env.VULTR_API_KEY,
          process.env.VULTR_API_TOKEN,
        )!
        const region = firstNonBlank(process.env.VULTR_DEFAULT_REGION, 'ewr')!
        const plan = firstNonBlank(
          process.env.VULTR_DEFAULT_PLAN,
          'vc2-1c-1gb',
        )!
        const osId = await vultr.resolveUbuntu2404OsId(
          apiKey,
          parsePositiveInt(process.env.VULTR_DEFAULT_OS_ID),
        )
        await vultr.assertPlanAvailable(apiKey, plan, region)
        const configuredPublicKeys = parseCsvList(
          firstNonBlank(
            process.env.VULTR_PROVISION_PUBLIC_KEYS,
            process.env.SSH_PROVISION_PUBLIC_KEYS,
          ),
        )
        const derivedPublicKey = derivePublicSshKeyFromPrivateKey(
          process.env.SSH_PROVISION_PRIVATE_KEY,
        )
        const fallbackPublicKeyCount =
          configuredPublicKeys.length + (derivedPublicKey ? 1 : 0)
        const accountPublicKeys = await vultr.getSshKeyPublicKeys(
          apiKey,
          parseCsvList(process.env.VULTR_DEFAULT_SSH_KEY_IDS),
        )
        const publicKeyCount =
          accountPublicKeys.length > 0
            ? accountPublicKeys.length
            : fallbackPublicKeyCount
        if (publicKeyCount === 0) {
          throw new Error(
            'Vultr API token is valid, but no SSH public keys are available. Add a Vultr account SSH key, VULTR_PROVISION_PUBLIC_KEYS, or SSH_PROVISION_PUBLIC_KEYS for cloud-init provisioning.',
          )
        }

        return `${result.message || 'Vultr API token verified'}; ${plan}@${region}; Ubuntu 24.04 os_id=${osId}; sshKeyCount=${publicKeyCount}`
      },
    ),
    runCheck(
      'RareCloud',
      [
        firstNonBlank(
          process.env.RARECLOUD_API_KEY,
          process.env.RARECLOUD_API_TOKEN,
        )
          ? ''
          : 'RARECLOUD_API_KEY or RARECLOUD_API_TOKEN',
      ].filter(Boolean),
      async () => {
        const result = await rarecloud.verifyApiToken(
          firstNonBlank(
            process.env.RARECLOUD_API_KEY,
            process.env.RARECLOUD_API_TOKEN,
          )!,
        )
        return result.message
      },
    ),
    runCheck(
      'OVHcloud',
      [
        firstNonBlank(
          process.env.OVHCLOUD_APPLICATION_KEY,
          process.env.OVH_APP_KEY,
        )
          ? ''
          : 'OVHCLOUD_APPLICATION_KEY or OVH_APP_KEY',
        firstNonBlank(
          process.env.OVHCLOUD_APPLICATION_SECRET,
          process.env.OVH_APP_SECRET,
        )
          ? ''
          : 'OVHCLOUD_APPLICATION_SECRET or OVH_APP_SECRET',
        firstNonBlank(
          process.env.OVHCLOUD_CONSUMER_KEY,
          process.env.OVH_CON_KEY,
        )
          ? ''
          : 'OVHCLOUD_CONSUMER_KEY or OVH_CON_KEY',
      ].filter(Boolean),
      verifyOvhcloud,
    ),
  ])

  for (const check of checks) {
    const marker =
      check.status === 'ok'
        ? 'OK'
        : check.status === 'missing'
          ? 'MISSING'
          : 'FAILED'
    console.log(`${marker} ${check.name}: ${check.detail}`)
  }

  if (checks.some((check) => check.status !== 'ok')) {
    process.exitCode = 1
  }
}

void main()
