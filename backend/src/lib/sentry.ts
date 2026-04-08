import * as Sentry from '@sentry/node'
import { config } from '@/config'

async function initSentry() {
  if (!config.sentry.dsn) return

  const integrations = []
  try {
    const { nodeProfilingIntegration } = await import('@sentry/profiling-node')
    integrations.push(nodeProfilingIntegration())
  } catch (error) {
    console.warn('Sentry profiling disabled:', error)
  }

  Sentry.init({
    dsn: config.sentry.dsn,
    integrations,
    tracesSampleRate: 1.0,
  })
}

void initSentry()

export default Sentry
