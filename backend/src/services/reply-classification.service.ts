import { ReplyClassification } from '@shared/db/src/types'

// OOO (Out of Office) keywords for detection
const OOO_KEYWORDS = [
  'out of office',
  'out of the office',
  'away from office',
  'away from the office',
  'on vacation',
  'on holiday',
  'on leave',
  'automatic reply',
  'auto-reply',
  'autoreply',
  'automated response',
  'i am currently out',
  'i will be out',
  'i am away',
  'i will be away',
  'limited access to email',
  'limited email access',
  'not in the office',
  'currently unavailable',
  'maternity leave',
  'paternity leave',
  'sick leave',
  'annual leave',
  'returning on',
  'back in the office',
  'back on',
]

// Positive sentiment keywords
const POSITIVE_KEYWORDS = [
  'interested',
  'sounds great',
  'sounds good',
  'love to',
  'would love',
  "let's talk",
  'lets talk',
  "let's chat",
  'lets chat',
  'set up a call',
  'schedule a call',
  'book a meeting',
  'schedule a meeting',
  'yes please',
  'definitely',
  'absolutely',
  'count me in',
  'sign me up',
  'very interested',
  'great timing',
  'perfect timing',
  'this is exactly',
  'exactly what i need',
  'looking forward',
  "can't wait",
  'excited',
  'tell me more',
  'more information',
  'send me more',
  'send over',
  'sounds interesting',
  "i'd like to",
  'i would like to',
  'please send',
  'when can we',
  "let's do it",
  'lets do it',
]

// Negative sentiment keywords
const NEGATIVE_KEYWORDS = [
  'not interested',
  'no thanks',
  'no thank you',
  'please remove',
  'remove me',
  'unsubscribe',
  'stop emailing',
  'stop contacting',
  "don't contact",
  'do not contact',
  'not a fit',
  'not the right fit',
  'not looking',
  'not in the market',
  'already have',
  'we already use',
  'no longer',
  'wrong person',
  'wrong company',
  'not the right person',
  'please stop',
  'take me off',
  'opt out',
  'not relevant',
  "doesn't apply",
  'does not apply',
  'leave me alone',
  'spam',
  'reported as spam',
  'marked as spam',
  'never contact',
  'this is unwanted',
  'unwanted email',
  'harassment',
]

/**
 * Classifies a reply based on its content
 */
export function classifyReply(
  subject: string,
  body: string,
): ReplyClassification {
  const text = `${subject} ${body}`.toLowerCase()

  // First check for OOO - highest priority
  if (isOutOfOffice(text)) {
    return 'ooo'
  }

  // Calculate sentiment scores
  const positiveScore = calculateScore(text, POSITIVE_KEYWORDS)
  const negativeScore = calculateScore(text, NEGATIVE_KEYWORDS)

  // Determine classification based on scores
  if (positiveScore > negativeScore && positiveScore > 0) {
    return 'positive'
  }

  if (negativeScore > positiveScore && negativeScore > 0) {
    return 'negative'
  }

  return 'neutral'
}

/**
 * Checks if the email appears to be an out-of-office reply
 */
export function isOutOfOffice(text: string): boolean {
  const lowerText = text.toLowerCase()
  return OOO_KEYWORDS.some((keyword) => lowerText.includes(keyword))
}

/**
 * Calculates a score based on keyword matches
 */
function calculateScore(text: string, keywords: string[]): number {
  let score = 0

  for (const keyword of keywords) {
    if (text.includes(keyword)) {
      // Longer keywords get higher weight as they're more specific
      score += keyword.split(' ').length
    }
  }

  return score
}

/**
 * Gets a human-readable label for a classification
 */
export function getClassificationLabel(
  classification: ReplyClassification,
): string {
  const labels: Record<ReplyClassification, string> = {
    positive: 'Positive',
    negative: 'Negative',
    neutral: 'Neutral',
    ooo: 'Out of Office',
  }

  return labels[classification]
}

/**
 * Gets a color for styling based on classification
 */
export function getClassificationColor(
  classification: ReplyClassification,
): string {
  const colors: Record<ReplyClassification, string> = {
    positive: 'green',
    negative: 'red',
    neutral: 'gray',
    ooo: 'blue',
  }

  return colors[classification]
}

/**
 * Batch classify multiple replies
 */
export function classifyReplies(
  replies: Array<{ subject: string; body: string }>,
): ReplyClassification[] {
  return replies.map((reply) => classifyReply(reply.subject, reply.body))
}
