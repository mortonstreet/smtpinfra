import type { NextConfig } from 'next'
import { withSentryConfig } from '@sentry/nextjs'

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_LOGO_DEV_TOKEN:
      process.env.NEXT_PUBLIC_LOGO_DEV_TOKEN ??
      process.env.LOGO_DEV_TOKEN ??
      '',
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'img.logo.dev',
      },
    ],
  },
}

const sentryProject =
  process.env.SENTRY_FRONTEND_PROJECT ?? process.env.SENTRY_PROJECT
const canUploadSentrySourcemaps = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && sentryProject,
)

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: sentryProject,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  widenClientFileUpload: true,
  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
  sourcemaps: {
    disable: !canUploadSentrySourcemaps,
  },
})
