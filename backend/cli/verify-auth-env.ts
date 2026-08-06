import dotenv from 'dotenv'

dotenv.config({ path: '.env' })
dotenv.config({ path: '../frontend/.env.local', override: false })

type Check = {
  label: string
  envNames: string[]
  required?: boolean
}

const hasValue = (envName: string) => Boolean(process.env[envName]?.trim())
const firstSet = (envNames: string[]) => envNames.find(hasValue)

const checks: Check[] = [
  {
    label: 'App port',
    envNames: ['PORT'],
  },
  {
    label: 'Clerk secret key',
    envNames: ['CLERK_SECRET_KEY'],
    required: true,
  },
  {
    label: 'Clerk publishable key',
    envNames: ['CLERK_PUBLISHABLE_KEY', 'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY'],
    required: true,
  },
  {
    label: 'Clerk webhook signing secret',
    envNames: ['CLERK_WEBHOOK_SECRET', 'CLERK_WEBHOOK_SIGNING_SECRET'],
    required: true,
  },
  {
    label: 'Clerk authorized parties',
    envNames: ['CLERK_AUTHORIZED_PARTIES'],
  },
  {
    label: 'Backend Sentry DSN',
    envNames: ['SENTRY_DSN'],
  },
  {
    label: 'Sentry auth token',
    envNames: ['SENTRY_AUTH_TOKEN'],
  },
  {
    label: 'Sentry org',
    envNames: ['SENTRY_ORG'],
  },
  {
    label: 'Sentry backend project',
    envNames: ['SENTRY_PROJECT', 'SENTRY_BACKEND_PROJECT'],
  },
  {
    label: 'Frontend Sentry DSN',
    envNames: ['NEXT_PUBLIC_SENTRY_DSN'],
  },
  {
    label: 'PostHog project token',
    envNames: ['POSTHOG_PROJECT_TOKEN', 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN'],
  },
  {
    label: 'PostHog host',
    envNames: ['POSTHOG_HOST', 'NEXT_PUBLIC_POSTHOG_HOST'],
  },
]

let failed = false

for (const check of checks) {
  const envName = firstSet(check.envNames)
  if (envName) {
    console.log(`OK ${check.label}: ${envName}=<set>`)
    continue
  }

  const severity = check.required ? 'MISSING' : 'WARN'
  console.log(`${severity} ${check.label}: ${check.envNames.join(' or ')}`)
  failed ||= Boolean(check.required)
}

if (failed) {
  process.exitCode = 1
}
