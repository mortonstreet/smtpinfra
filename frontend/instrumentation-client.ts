import * as Sentry from '@sentry/nextjs'
import { isUsableSentryDsn } from '@/lib/sentry-dsn'
import posthog from 'posthog-js'

const isPostHogEnabled = process.env.NEXT_PUBLIC_POSTHOG_ENABLED === 'true'
const postHogToken =
  process.env.NEXT_PUBLIC_POSTHOG_KEY ??
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
const postHogHost =
  process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'

if (isUsableSentryDsn(process.env.NEXT_PUBLIC_SENTRY_DSN)) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment:
      process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
    replaysSessionSampleRate: 0.05,
    replaysOnErrorSampleRate: 1.0,
    integrations: [Sentry.replayIntegration()],
  })
}

if (isPostHogEnabled && postHogToken) {
  posthog.init(postHogToken, {
    api_host: postHogHost,
    defaults: '2025-11-30',
    capture_pageview: 'history_change',
    mask_all_element_attributes: true,
    mask_personal_data_properties: true,
    session_recording: {
      maskAllInputs: true,
      maskTextSelector:
        '[data-private], [data-sensitive], input, textarea, [contenteditable="true"]',
      blockSelector:
        '[data-recording-blocked], .ph-no-capture, .ph-no-record',
    },
  })
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
