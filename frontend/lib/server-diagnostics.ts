export interface ServerConnectionTestResult {
  connected: boolean
  error?: string
  responseTime?: number
  smtpReachableExternally?: boolean
  smtpReachableLocally?: boolean
  provisioningCanContinue?: boolean
  warning?: string
}

export interface ServerProvisioningStepSummary {
  step: string
  success: boolean
  detail?: string
  error?: string
}

export interface ServerProvisioningSummary {
  success: boolean
  target: {
    host: string
    port: number
  }
  steps: ServerProvisioningStepSummary[]
}

export const formatProvisioningStepLabel = (step: string) =>
  step
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')

export const summarizeConnectionFailure = (
  result: ServerConnectionTestResult,
  fallback = 'Unknown SMTP error',
) => [result.error || fallback, result.warning].filter(Boolean).join(' ')

export const connectionResultStatus = (result: ServerConnectionTestResult) => {
  if (result.connected) return 'connected'
  if (result.provisioningCanContinue || result.smtpReachableLocally) {
    return 'warning'
  }
  return 'error'
}

export const summarizeProvisioningFailure = (
  result: ServerProvisioningSummary,
  fallback = 'Unknown provisioning error',
) => {
  const failedSteps = result.steps.filter((step) => !step.success)

  if (failedSteps.length === 0) {
    return fallback
  }

  const missingMailboxScripts = failedSteps.some(
    (step) =>
      (step.step === 'mailbox_add_script' ||
        step.step === 'mailbox_remove_script') &&
      (step.error || '').toLowerCase().includes('could not locate'),
  )

  if (missingMailboxScripts) {
    return 'Mailbox helper scripts are missing. Run Repair on this server, then test provisioning again.'
  }

  return failedSteps
    .slice(0, 2)
    .map((step) => {
      const summary = step.error || step.detail || fallback
      return `${formatProvisioningStepLabel(step.step)}: ${summary}`
    })
    .join(' | ')
}
