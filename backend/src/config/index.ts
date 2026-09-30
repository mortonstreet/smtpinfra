import dotenv from 'dotenv'
import { z } from 'zod'

dotenv.config()

const optionalPositiveInt = z.preprocess(
  (value) => (typeof value === 'string' && !value.trim() ? undefined : value),
  z.coerce.number().int().positive().optional(),
)

const envSchema = z.object({
  PORT: z.coerce.number().default(8000),
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  AUTH_PROVIDER: z.string().default('better-auth'),
  CORS_ORIGIN: z
    .string()
    .default('*')
    .transform((val) => {
      if (val === '*') return '*'
      return val.includes(',') ? val.split(',').map((s) => s.trim()) : val
    }),
  BACKEND_URL: z.string().url().default('http://localhost:8000'),
  FRONTEND_URL: z.string().url(),
  DATABASE_URL: z.string().url(),
  DB_HOST: z.string(),
  DB_PORT: z.coerce.number(),
  DB_USER: z.string(),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(2),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(1000).default(5000),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(10000),
  PRISMA_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(20).default(1),
  PRISMA_POOL_TIMEOUT_SECONDS: z.coerce.number().int().min(1).default(5),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  BETTERSTACK_TOKEN: z.string(),
  BETTERSTACK_HOST: z.string(),
  SENTRY_DSN: z.string(),
  JWT_SECRET: z.string(),
  WEBHOOK_API_KEY: z.string(),
  BETTER_AUTH_SECRET: z.string().min(32).optional(),
  BETTER_AUTH_TOKEN: z.string().min(32).optional(),
  CLERK_SECRET_KEY: z.string().optional(),
  CLERK_PUBLISHABLE_KEY: z.string().optional(),
  CLERK_WEBHOOK_SECRET: z.string().optional(),
  CLERK_WEBHOOK_SIGNING_SECRET: z.string().optional(),
  CLERK_AUTHORIZED_PARTIES: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string(),
  STRIPE_SECRET_KEY: z.string(),
  STRIPE_WEBHOOK_SECRET: z.string(),
  RESEND_API_KEY: z.string().default(''),
  RESEND_FROM_EMAIL: z.string().email().default('noreply@smtpinfra.com'),
  RESEND_FROM_NAME: z.string().default('SMTP INFRA'),
  SMARTLEAD_API_KEY: z.string().optional(),
  MCP_API_KEY: z.string().default(''),
  RBL_MONITOR_URL: z.string().url().default('http://localhost:8001'),
  RBL_DAILY_DIGEST_CRON: z.string().default('0 13 * * *'),
  // Already provisioned for the Python rbl-monitor container; the Node
  // blacklist checker needs it too, because the public Spamhaus mirrors refuse
  // queries from cloud resolvers.
  SPAMHAUS_DQS_KEY: z.string().optional(),
  // Optional: adds the three Abusix zones to client domain audits.
  ABUSIX_KEY: z.string().optional(),
  REPUTATION_SLACK_WEBHOOK_URL: z.string().optional(),
  SLACK_WEBHOOK_URL: z.string().optional(),
  PDNS_API_KEY: z.string().optional(),
  PDNS_NAMESERVERS: z.string().default('ns1.smtpinfra.com,ns2.smtpinfra.com'),
  PDNS_TARGETS: z.string().optional(),
  PLATFORM_DNS_ZONE: z.string().default('smtpinfra.com'),
  PLATFORM_DNS_HOSTMASTER: z.string().default('hostmaster.smtpinfra.com'),
  URL_FORWARDING_TARGET_IPS: z.string().optional(),
  URL_FORWARDING_TARGET_HOST: z.string().optional(),
  URL_FORWARDING_TTL: optionalPositiveInt,
  HETZNER_API_KEY: z.string().optional(),
  HETZNER_API_TOKEN: z.string().optional(),
  HETZNER_DEFAULT_LOCATION: z.string().optional(),
  HETZNER_DEFAULT_SERVER_TYPE: z.string().optional(),
  HETZNER_DEFAULT_IMAGE: z.string().optional(),
  HETZNER_DEFAULT_SSH_KEY_IDS: z.string().optional(),
  CONTABO_CLIENT_ID: z.string().optional(),
  CONTABO_CLIENT_SECRET: z.string().optional(),
  CONTABO_API_USER: z.string().optional(),
  CONTABO_API_PASSWORD: z.string().optional(),
  CONTABO_DEFAULT_PRODUCT_ID: z.string().optional(),
  CONTABO_DEFAULT_REGION: z.string().optional(),
  CONTABO_DEFAULT_IMAGE_ID: z.string().optional(),
  CONTABO_DEFAULT_PERIOD: z.coerce.number().int().optional(),
  CONTABO_DEFAULT_SSH_KEY_IDS: z.string().optional(),
  CONTABO_PROVISION_PUBLIC_KEYS: z.string().optional(),
  CONTABO_API_BASE_URL: z.string().default('https://api.contabo.com'),
  CONTABO_AUTH_URL: z
    .string()
    .default(
      'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token',
    ),
  VULTR_API_KEY: z.string().optional(),
  VULTR_API_TOKEN: z.string().optional(),
  VULTR_DEFAULT_REGION: z.string().optional(),
  VULTR_DEFAULT_PLAN: z.string().optional(),
  VULTR_DEFAULT_OS_ID: optionalPositiveInt,
  VULTR_DEFAULT_SSH_KEY_IDS: z.string().optional(),
  VULTR_PROVISION_PUBLIC_KEYS: z.string().optional(),
  RARECLOUD_API_KEY: z.string().optional(),
  RARECLOUD_API_TOKEN: z.string().optional(),
  OVHCLOUD_APPLICATION_KEY: z.string().optional(),
  OVHCLOUD_APPLICATION_SECRET: z.string().optional(),
  OVHCLOUD_CONSUMER_KEY: z.string().optional(),
  OVHCLOUD_ENDPOINT: z.string().optional(),
  OVHCLOUD_PROJECT_ID: z.string().optional(),
  OVHCLOUD_DEFAULT_REGION: z.string().optional(),
  OVHCLOUD_DEFAULT_FLAVOR_ID: z.string().optional(),
  OVHCLOUD_DEFAULT_IMAGE_ID: z.string().optional(),
  OVHCLOUD_DEFAULT_SSH_KEY_ID: z.string().optional(),
  OVH_APP_KEY: z.string().optional(),
  OVH_APP_SECRET: z.string().optional(),
  OVH_CON_KEY: z.string().optional(),
  OVH_ENDPOINT: z.string().optional(),
  OVH_PROJECT_ID: z.string().optional(),
  OVH_DEFAULT_REGION: z.string().optional(),
  OVH_DEFAULT_FLAVOR_ID: z.string().optional(),
  OVH_DEFAULT_IMAGE_ID: z.string().optional(),
  OVH_DEFAULT_SSH_KEY_ID: z.string().optional(),
  CLOUDFLARE_API_KEY: z.string().optional(),
  CLOUDFLARE_API_TOKEN: z.string().optional(),
  CLOUDFLARE_ACCOUNT_ID: z.string().optional(),
  CLOUDFLARE_ZONE_ID: z.string().optional(),
  CLOUDFLARE_ZONE_NAME: z.string().optional(),
  CLOUDFLARE_TTL: optionalPositiveInt,
  PORKBUN_API_KEY: z.string().optional(),
  PORKBUN_SECRET_KEY: z.string().optional(),
  PORKBUN_SECRET_API_KEY: z.string().optional(),
  PORKBUN_DOMAIN: z.string().optional(),
  // Pusher/Soketi
  PUSHER_ENABLED: z
    .string()
    .default('false')
    .transform((val) => val === 'true'),
  PUSHER_APP_ID: z.string().default('app-id'),
  PUSHER_KEY: z.string().default('app-key'),
  PUSHER_SECRET: z.string().default('app-secret'),
  PUSHER_HOST: z.string().default('localhost'),
  PUSHER_PORT: z.coerce.number().default(6001),
  PUSHER_USE_TLS: z
    .string()
    .default('false')
    .transform((val) => val === 'true'),
  // Optional — enables SSH-based mailbox provisioning
  SSH_PROVISION_PRIVATE_KEY: z.string().optional(),
  SSH_PROVISION_PUBLIC_KEYS: z.string().optional(),
  SMTP_CONNECTION_TIMEOUT: z.coerce.number().int().min(1000).default(15000),
  // A passing SMTP/IMAP check stays usable this long before the export
  // preflight re-probes. Must comfortably exceed how long a full scan takes,
  // or every result expires before the operator can act on it.
  SMTP_HEALTH_CHECK_FRESHNESS_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .default(720),
  START_WORKERS: z
    .string()
    .default('true')
    .transform((val) => val !== 'false'),
})

const env = envSchema.parse(process.env)
const DEVELOPMENT_BETTER_AUTH_SECRET =
  'smtpinfra-development-better-auth-secret'

const rblMonitorHostname = new URL(env.RBL_MONITOR_URL).hostname
const localRblMonitorHostnames = new Set(['localhost', '127.0.0.1', '::1'])

if (
  env.NODE_ENV === 'production' &&
  localRblMonitorHostnames.has(rblMonitorHostname) &&
  process.env.RBL_MONITOR_ALLOW_LOCAL !== 'true'
) {
  throw new Error(
    'RBL_MONITOR_URL must point at the production rbl-monitor service. Use an internal service URL such as http://rbl-monitor:8000, or set RBL_MONITOR_ALLOW_LOCAL=true only for a deliberate localhost sidecar deployment.',
  )
}

const resolveBetterAuthSecret = () => {
  const secret = env.BETTER_AUTH_SECRET ?? env.BETTER_AUTH_TOKEN

  if (secret) {
    return secret
  }

  if (env.NODE_ENV === 'production') {
    throw new Error(
      'BETTER_AUTH_SECRET must be set in production. Generate one with `openssl rand -base64 32` and keep it stable across deploys. BETTER_AUTH_TOKEN is accepted as a legacy alias.',
    )
  }

  return DEVELOPMENT_BETTER_AUTH_SECRET
}

const resolveResendApiKey = () => {
  const apiKey = env.RESEND_API_KEY.trim()

  if (!apiKey && env.NODE_ENV === 'production') {
    throw new Error(
      'RESEND_API_KEY must be set in production because login OTP emails are sent through Resend.',
    )
  }

  return apiKey
}

const powerDnsTargetSchema = z.object({
  name: z.string().optional(),
  host: z.string().min(1),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  apiKey: z.string().optional(),
  pdnsApiKey: z.string().optional(),
})

const parseCsvList = (value: string): string[] =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

const firstNonBlank = (...values: Array<string | undefined>) => {
  for (const value of values) {
    const trimmed = value?.trim()
    if (trimmed) return trimmed
  }

  return undefined
}

const parseOptionalCsvList = (value?: string) =>
  value?.trim() ? parseCsvList(value) : []

const DEVELOPMENT_FRONTEND_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]

const withDevelopmentFrontendOrigins = (origins: string[]) => {
  if (env.NODE_ENV !== 'development') return origins
  return [...new Set([...origins, ...DEVELOPMENT_FRONTEND_ORIGINS])]
}

const parsePowerDnsTargets = (value?: string) => {
  if (!value?.trim()) return []

  const parsed = JSON.parse(value) as unknown
  const rawTargets = Array.isArray(parsed) ? parsed : [parsed]

  return z
    .array(powerDnsTargetSchema)
    .parse(rawTargets)
    .map((target) => ({
      name: target.name,
      host: target.host,
      port: target.port ?? 22,
      pdnsApiKey: target.pdnsApiKey ?? target.apiKey,
    }))
}

const resolveCorsOrigin = (
  corsOrigin: string | string[],
): string | string[] => {
  if (corsOrigin === '*') {
    const origins = withDevelopmentFrontendOrigins([env.FRONTEND_URL])
    return origins.length === 1 ? origins[0] : origins
  }

  if (!Array.isArray(corsOrigin)) {
    const origins = withDevelopmentFrontendOrigins([corsOrigin])
    return origins.length === 1 ? origins[0] : origins
  }

  const resolved = corsOrigin.flatMap((origin) =>
    origin === '*' ? [env.FRONTEND_URL] : [origin],
  )

  const origins = withDevelopmentFrontendOrigins(resolved)

  return origins.length === 1 ? origins[0] : origins
}

const getTrustedOrigins = (corsOrigin: string | string[]): string[] => {
  const resolved = resolveCorsOrigin(corsOrigin)
  if (Array.isArray(resolved)) return resolved
  return [resolved]
}

const resolvedCorsOrigin = resolveCorsOrigin(env.CORS_ORIGIN)

export const config = {
  authProvider: env.AUTH_PROVIDER,
  webhookApiKey: env.WEBHOOK_API_KEY,
  betterAuth: {
    secret: resolveBetterAuthSecret(),
  },
  clerk: {
    secretKey: firstNonBlank(env.CLERK_SECRET_KEY),
    publishableKey: firstNonBlank(
      env.CLERK_PUBLISHABLE_KEY,
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    ),
    webhookSecret: firstNonBlank(
      env.CLERK_WEBHOOK_SECRET,
      env.CLERK_WEBHOOK_SIGNING_SECRET,
    ),
    authorizedParties: parseOptionalCsvList(env.CLERK_AUTHORIZED_PARTIES),
  },
  jwt: {
    secret: env.JWT_SECRET,
  },
  port: env.PORT,
  nodeEnv: env.NODE_ENV,
  startWorkers: env.START_WORKERS,
  frontendUrl: env.FRONTEND_URL,
  backendUrl: env.BACKEND_URL,
  corsOrigin: resolvedCorsOrigin,
  trustedOrigins: getTrustedOrigins(env.CORS_ORIGIN),
  databaseUrl: env.DATABASE_URL,
  db: {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    poolMax: env.DB_POOL_MAX,
    connectionTimeoutMs: env.DB_CONNECTION_TIMEOUT_MS,
    idleTimeoutMs: env.DB_IDLE_TIMEOUT_MS,
    prismaConnectionLimit: env.PRISMA_CONNECTION_LIMIT,
    prismaPoolTimeoutSeconds: env.PRISMA_POOL_TIMEOUT_SECONDS,
  },
  redis: {
    url: env.REDIS_URL,
    useTLS: env.REDIS_URL.startsWith('rediss://'),
  },
  logger: {
    betterstackToken: env.BETTERSTACK_TOKEN,
    betterstackHost: env.BETTERSTACK_HOST,
  },
  sentry: {
    dsn: env.SENTRY_DSN,
  },
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY,
  },
  resend: {
    apiKey: resolveResendApiKey(),
    fromEmail: env.RESEND_FROM_EMAIL,
    fromName: env.RESEND_FROM_NAME,
  },
  smartlead: {
    apiKey: env.SMARTLEAD_API_KEY,
  },
  powerdns: {
    apiKey: env.PDNS_API_KEY,
    nameservers: parseCsvList(env.PDNS_NAMESERVERS),
    targets: parsePowerDnsTargets(env.PDNS_TARGETS),
  },
  infrastructureProviders: {
    hetzner: {
      apiKey: firstNonBlank(env.HETZNER_API_KEY, env.HETZNER_API_TOKEN),
      defaultLocation: firstNonBlank(env.HETZNER_DEFAULT_LOCATION),
      defaultServerType: firstNonBlank(env.HETZNER_DEFAULT_SERVER_TYPE),
      defaultImage: firstNonBlank(env.HETZNER_DEFAULT_IMAGE),
      defaultSshKeyIds: parseOptionalCsvList(env.HETZNER_DEFAULT_SSH_KEY_IDS),
    },
    contabo: {
      clientId: firstNonBlank(env.CONTABO_CLIENT_ID),
      clientSecret: firstNonBlank(env.CONTABO_CLIENT_SECRET),
      apiUser: firstNonBlank(env.CONTABO_API_USER),
      apiPassword: firstNonBlank(env.CONTABO_API_PASSWORD),
      defaultProductId: firstNonBlank(env.CONTABO_DEFAULT_PRODUCT_ID),
      defaultRegion: firstNonBlank(env.CONTABO_DEFAULT_REGION),
      defaultImageId: firstNonBlank(env.CONTABO_DEFAULT_IMAGE_ID),
      defaultPeriod: env.CONTABO_DEFAULT_PERIOD,
      defaultSshKeyIds: parseOptionalCsvList(env.CONTABO_DEFAULT_SSH_KEY_IDS),
      provisionPublicKeys: parseOptionalCsvList(
        firstNonBlank(
          env.CONTABO_PROVISION_PUBLIC_KEYS,
          env.SSH_PROVISION_PUBLIC_KEYS,
        ),
      ),
      apiBaseUrl: env.CONTABO_API_BASE_URL.replace(/\/+$/, ''),
      authUrl: env.CONTABO_AUTH_URL,
    },
    vultr: {
      apiKey: firstNonBlank(env.VULTR_API_KEY, env.VULTR_API_TOKEN),
      defaultRegion: firstNonBlank(env.VULTR_DEFAULT_REGION),
      defaultPlan: firstNonBlank(env.VULTR_DEFAULT_PLAN),
      defaultOsId: env.VULTR_DEFAULT_OS_ID,
      defaultSshKeyIds: parseOptionalCsvList(env.VULTR_DEFAULT_SSH_KEY_IDS),
      provisionPublicKeys: parseOptionalCsvList(
        firstNonBlank(
          env.VULTR_PROVISION_PUBLIC_KEYS,
          env.SSH_PROVISION_PUBLIC_KEYS,
        ),
      ),
    },
    rarecloud: {
      apiKey: firstNonBlank(env.RARECLOUD_API_KEY, env.RARECLOUD_API_TOKEN),
    },
    ovhcloud: {
      applicationKey: firstNonBlank(
        env.OVHCLOUD_APPLICATION_KEY,
        env.OVH_APP_KEY,
      ),
      applicationSecret: firstNonBlank(
        env.OVHCLOUD_APPLICATION_SECRET,
        env.OVH_APP_SECRET,
      ),
      consumerKey: firstNonBlank(env.OVHCLOUD_CONSUMER_KEY, env.OVH_CON_KEY),
      endpoint: firstNonBlank(
        env.OVHCLOUD_ENDPOINT,
        env.OVH_ENDPOINT,
        'ovh-us',
      ),
      projectId: firstNonBlank(env.OVHCLOUD_PROJECT_ID, env.OVH_PROJECT_ID),
      defaultRegion: firstNonBlank(
        env.OVHCLOUD_DEFAULT_REGION,
        env.OVH_DEFAULT_REGION,
      ),
      defaultFlavorId: firstNonBlank(
        env.OVHCLOUD_DEFAULT_FLAVOR_ID,
        env.OVH_DEFAULT_FLAVOR_ID,
      ),
      defaultImageId: firstNonBlank(
        env.OVHCLOUD_DEFAULT_IMAGE_ID,
        env.OVH_DEFAULT_IMAGE_ID,
      ),
      defaultSshKeyId: firstNonBlank(
        env.OVHCLOUD_DEFAULT_SSH_KEY_ID,
        env.OVH_DEFAULT_SSH_KEY_ID,
      ),
    },
    cloudflare: {
      apiKey: firstNonBlank(env.CLOUDFLARE_API_KEY, env.CLOUDFLARE_API_TOKEN),
      accountId: firstNonBlank(env.CLOUDFLARE_ACCOUNT_ID),
      zoneId: firstNonBlank(env.CLOUDFLARE_ZONE_ID),
      zoneName: firstNonBlank(env.CLOUDFLARE_ZONE_NAME, env.PLATFORM_DNS_ZONE),
      ttl: env.CLOUDFLARE_TTL,
    },
    porkbun: {
      apiKey: firstNonBlank(env.PORKBUN_API_KEY),
      secretApiKey: firstNonBlank(
        env.PORKBUN_SECRET_API_KEY,
        env.PORKBUN_SECRET_KEY,
      ),
      domain: firstNonBlank(env.PORKBUN_DOMAIN, env.PLATFORM_DNS_ZONE),
    },
  },
  platformDns: {
    zone: env.PLATFORM_DNS_ZONE,
    hostmaster: env.PLATFORM_DNS_HOSTMASTER,
  },
  urlForwarding: {
    targetIps: parseOptionalCsvList(env.URL_FORWARDING_TARGET_IPS),
    targetHost: firstNonBlank(env.URL_FORWARDING_TARGET_HOST),
    ttl: env.URL_FORWARDING_TTL ?? 300,
  },
  mcp: {
    apiKey: env.MCP_API_KEY,
  },
  rblMonitor: {
    url: env.RBL_MONITOR_URL,
  },
  reputation: {
    dailyDigestCron: env.RBL_DAILY_DIGEST_CRON,
    spamhausDqsKey: firstNonBlank(env.SPAMHAUS_DQS_KEY),
    abusixKey: firstNonBlank(env.ABUSIX_KEY),
    slackWebhookUrl: firstNonBlank(
      env.REPUTATION_SLACK_WEBHOOK_URL,
      env.SLACK_WEBHOOK_URL,
    ),
  },
  pusher: {
    enabled: env.PUSHER_ENABLED,
    appId: env.PUSHER_APP_ID,
    key: env.PUSHER_KEY,
    secret: env.PUSHER_SECRET,
    host: env.PUSHER_HOST,
    port: env.PUSHER_PORT,
    useTLS: env.PUSHER_USE_TLS,
  },
  ssh: {
    provisionPrivateKey: env.SSH_PROVISION_PRIVATE_KEY,
    provisionPublicKeys: parseOptionalCsvList(env.SSH_PROVISION_PUBLIC_KEYS),
  },
  smtp: {
    connectionTimeout: env.SMTP_CONNECTION_TIMEOUT,
    healthCheckFreshnessMinutes: env.SMTP_HEALTH_CHECK_FRESHNESS_MINUTES,
  },
} as const

export type Config = typeof config
