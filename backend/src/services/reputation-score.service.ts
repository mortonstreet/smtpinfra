import {
  BlacklistStatus,
  IpMetrics,
  AuthenticationStatus,
  BLACKLIST_PROVIDERS,
} from '@shared/types/src'

/**
 * Calculate IP reputation score based on blacklist status and metrics
 * Score ranges from 0-100
 */
export const calculateIpReputationScore = (
  blacklistStatus: BlacklistStatus[],
  metrics: IpMetrics,
): number => {
  let score = 100

  // Blacklist penalties (most significant factor)
  for (const bl of blacklistStatus) {
    // `=== true` on purpose: a null is an unanswered lookup, not a clean one.
    // It must not deduct, and it must not be mistaken for a pass either — see
    // the coverage model that replaces this scorer.
    if (bl.listed === true) {
      const provider = BLACKLIST_PROVIDERS.find((p) => p.code === bl.provider)
      if (provider) {
        switch (provider.importance) {
          case 'critical':
            score -= 40
            break
          case 'high':
            score -= 25
            break
          case 'medium':
            score -= 15
            break
          case 'low':
            score -= 10
            break
        }
      }
    }
  }

  // Delivery rate impact (target: >90%)
  if (metrics.deliveryRate < 90) {
    score -= Math.round(90 - metrics.deliveryRate)
  }

  // Bounce rate impact (target: <5%)
  if (metrics.bounceRate > 5) {
    score -= Math.round((metrics.bounceRate - 5) * 2)
  }

  // Complaint rate impact (target: <0.1%)
  if (metrics.complaintRate > 0.1) {
    score -= Math.round(metrics.complaintRate * 100)
  }

  // Ensure score is within bounds
  return Math.max(0, Math.min(100, Math.round(score)))
}

/**
 * Get score status label
 */
export const getScoreStatus = (
  score: number,
): 'excellent' | 'good' | 'fair' | 'poor' | 'critical' => {
  if (score >= 90) return 'excellent'
  if (score >= 75) return 'good'
  if (score >= 50) return 'fair'
  if (score >= 25) return 'poor'
  return 'critical'
}

/**
 * Calculate domain authentication score
 * Score is percentage of passing checks (0-100)
 */
export const calculateDomainAuthScore = (
  authStatus: AuthenticationStatus,
): number => {
  let validCount = 0
  const totalChecks = 3

  if (authStatus.spf?.valid) validCount++
  if (authStatus.dkim?.valid) validCount++
  if (authStatus.dmarc?.valid) validCount++

  return Math.round((validCount / totalChecks) * 100)
}

/**
 * Get domain health status label
 */
export const getDomainHealthStatus = (
  authStatus: AuthenticationStatus,
): 'healthy' | 'partial' | 'unhealthy' => {
  const authScore = calculateDomainAuthScore(authStatus)

  if (authScore === 100) return 'healthy'
  if (authScore >= 33) return 'partial'
  return 'unhealthy'
}

/**
 * Calculate warmup progress percentage
 * Based on typical 14-day warmup period
 */
export const calculateWarmupProgress = (
  startDate: Date,
  targetDays: number = 14,
): number => {
  const now = new Date()
  const daysPassed = Math.floor(
    (now.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24),
  )

  return Math.min(100, Math.round((daysPassed / targetDays) * 100))
}

/**
 * Get warmup status label
 */
export const getWarmupStatus = (
  inboxRate: number,
  daysPassed: number,
): 'ready' | 'good' | 'improving' | 'early' | 'warning' => {
  // After 14 days with good inbox rate
  if (daysPassed >= 14 && inboxRate >= 80) return 'ready'

  // Good progress
  if (inboxRate >= 80) return 'good'
  if (inboxRate >= 60) return 'improving'
  if (daysPassed <= 5) return 'early'

  // Low inbox rate after initial period
  return 'warning'
}

/**
 * Calculate overall deliverability score for a provider
 */
export const calculateDeliverabilityScore = (
  delivered: number,
  sent: number,
): number => {
  if (sent === 0) return 0
  return Math.round((delivered / sent) * 100)
}

/**
 * Determine if a score change warrants an alert
 */
export const shouldAlertOnScoreDrop = (
  previousScore: number,
  currentScore: number,
  threshold: number = 20,
): boolean => {
  return previousScore - currentScore >= threshold
}

/**
 * Calculate inbox rate from warmup stats
 */
export const calculateInboxRate = (inbox: number, spam: number): number => {
  const total = inbox + spam
  if (total === 0) return 0
  return Math.round((inbox / total) * 100)
}

/**
 * The shape used when no metrics have been recorded.
 *
 * Every field is zero, including `deliveryRate`. It previously returned
 * `deliveryRate: 100, bounceRate: 0, complaintRate: 0` under the name
 * `getDefaultIpMetrics`, and `reputation.worker.ts` — the only caller that
 * *writes* a score — passed it straight to `calculateIpReputationScore`. So
 * every IP reputation in production was computed from a perfect set of numbers
 * nobody had measured, and an IP burned at Gmail scored identically to a
 * healthy one as long as it was on no blocklist.
 *
 * Zero is not a good answer either — an unmeasured sender is not a sender with
 * 0% delivery — which is why the write path now uses
 * `reputation-model.service`, where an absent observation contributes no
 * weight and the result carries a coverage figure. This remains only for the
 * read paths that need an `IpMetrics`-shaped object to render, and zeros there
 * read as "no data" rather than as an endorsement.
 */
export const getUnmeasuredIpMetrics = (): IpMetrics => ({
  totalSent: 0,
  deliveryRate: 0,
  bounceRate: 0,
  complaintRate: 0,
  avgResponseTime: 0,
})

/**
 * Default authentication status for new domains
 */
export const getDefaultAuthStatus = (): AuthenticationStatus => ({
  spf: { valid: false, issues: ['Not configured'] },
  dkim: { valid: false, issues: ['Not configured'] },
  dmarc: { valid: false, issues: ['Not configured'] },
})
