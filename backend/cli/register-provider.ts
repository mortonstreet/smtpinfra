/**
 * Register an infrastructure provider's credentials from the environment.
 *
 * `infrastructure_provider` held only a Porkbun row, so
 * `resolveActiveProvider(org, 'hetzner')` returned nothing and the application
 * could not reach the Hetzner token that already existed in the environment.
 * Every server-provisioning path was blocked on that one missing row.
 *
 * The secret is read from the environment and handed straight to
 * `upsertProvider`, which encrypts it. It is never printed, and the tool only
 * ever reports the length it saw.
 *
 * Usage:
 *   pnpm --filter backend cli:register-provider -- --provider=hetzner --org=<id>
 *   railway run --service backend -- pnpm --filter backend cli:register-provider -- --provider=hetzner --org=<id>
 */
import * as infrastructureService from '@/services/infrastructure.service'
import { db } from '@/lib/db'

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1]

/** Which env vars each provider's credentials come from. */
const ENV_BY_PROVIDER: Record<
  string,
  { apiKey: string; secretApiKey?: string }
> = {
  hetzner: { apiKey: 'HETZNER_API_KEY' },
  porkbun: { apiKey: 'PB_API_KEY', secretApiKey: 'PB_SECRET_KEY' },
  vultr: { apiKey: 'VULTR_API_KEY' },
  contabo: { apiKey: 'CONTABO_API_KEY' },
  cloudflare: { apiKey: 'CF_TOKEN' },
}

const run = async () => {
  const provider = arg('provider')
  const organizationId = arg('org')
  const apply = process.argv.includes('--apply')

  if (!provider || !organizationId) {
    console.error('usage: --provider=<name> --org=<organizationId> [--apply]')
    process.exit(1)
  }

  const envNames = ENV_BY_PROVIDER[provider]
  if (!envNames) {
    console.error(
      `unknown provider "${provider}". known: ${Object.keys(ENV_BY_PROVIDER).join(', ')}`,
    )
    process.exit(1)
  }

  const apiKey = process.env[envNames.apiKey]
  const secretApiKey = envNames.secretApiKey
    ? process.env[envNames.secretApiKey]
    : undefined

  console.log(`provider     : ${provider}`)
  console.log(`organization : ${organizationId}`)
  console.log(
    `${envNames.apiKey.padEnd(16)}: ${apiKey ? `present (${apiKey.length} chars)` : 'MISSING'}`,
  )
  if (envNames.secretApiKey) {
    console.log(
      `${envNames.secretApiKey.padEnd(16)}: ${secretApiKey ? `present (${secretApiKey.length} chars)` : 'MISSING'}`,
    )
  }

  if (!apiKey) {
    console.error(
      `\n${envNames.apiKey} is not set in this environment. Run under the environment that has it, e.g.\n  railway run --service backend -- <this command>`,
    )
    process.exit(1)
  }

  const existing = await db
    .selectFrom('infrastructure_provider')
    .select(['id', 'isActive', 'lastVerifiedAt'])
    .where('organizationId', '=', organizationId)
    .where('provider', '=', provider)
    .executeTakeFirst()

  console.log(
    `\nexisting row : ${existing ? `yes (active=${existing.isActive})` : 'none — will be created'}`,
  )

  if (!apply) {
    console.log('\nDry run — nothing written. Re-run with --apply.')
    process.exit(0)
  }

  await infrastructureService.upsertProvider({
    organizationId,
    provider: provider as never,
    name: 'default',
    apiKey,
    ...(secretApiKey ? { secretApiKey } : {}),
    isActive: true,
  })

  // Prove the stored credential actually works rather than assuming it.
  const saved = await db
    .selectFrom('infrastructure_provider')
    .select(['id'])
    .where('organizationId', '=', organizationId)
    .where('provider', '=', provider)
    .executeTakeFirstOrThrow()

  const verification = await infrastructureService
    .verifyProvider(organizationId, saved.id)
    .catch((error) => ({ ok: false, error: String(error).slice(0, 200) }))

  console.log(
    '\nsaved and verified:',
    JSON.stringify(verification).slice(0, 300),
  )
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(String(error).slice(0, 400))
    process.exit(1)
  })
