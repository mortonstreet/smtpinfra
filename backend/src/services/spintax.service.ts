import {
  SpintaxPreviewResult,
  SpintaxValidationResult,
} from '@shared/types/src'

// Spintax pattern: {option1|option2|option3}
const SPINTAX_REGEX = /\{([^{}]+)\}/g

// Merge field pattern: {{field_name}}
const MERGE_FIELD_REGEX = /\{\{(\w+)\}\}/g

// Nested spintax pattern (for validation)
const NESTED_SPINTAX_REGEX = /\{[^{}]*\{/

interface SpintaxBlock {
  original: string
  options: string[]
  selected?: string
}

interface MergeField {
  field: string
  value?: string
}

/**
 * Parse spintax blocks from text
 */
export const parseSpintax = (text: string): SpintaxBlock[] => {
  const blocks: SpintaxBlock[] = []
  let match

  const regex = new RegExp(SPINTAX_REGEX.source, 'g')
  while ((match = regex.exec(text)) !== null) {
    blocks.push({
      original: match[0],
      options: match[1].split('|').map((s) => s.trim()),
    })
  }

  return blocks
}

/**
 * Count unique spintax variations
 */
export const countVariations = (text: string): number => {
  const blocks = parseSpintax(text)
  if (blocks.length === 0) return 1

  return blocks.reduce((count, block) => count * block.options.length, 1)
}

/**
 * Render spintax with random selection
 */
export const renderSpintax = (text: string): string => {
  return text.replace(SPINTAX_REGEX, (match, options) => {
    const choices = options.split('|').map((s: string) => s.trim())
    return choices[Math.floor(Math.random() * choices.length)]
  })
}

/**
 * Render spintax with specific selections (for reproducibility)
 */
export const renderSpintaxWithSelections = (
  text: string,
  selections: number[],
): string => {
  let index = 0
  return text.replace(SPINTAX_REGEX, (match, options) => {
    const choices = options.split('|').map((s: string) => s.trim())
    const selection = selections[index] ?? 0
    index++
    return choices[selection % choices.length]
  })
}

/**
 * Parse merge fields from text
 */
export const parseMergeFields = (text: string): MergeField[] => {
  const fields: MergeField[] = []
  const seen = new Set<string>()
  let match

  const regex = new RegExp(MERGE_FIELD_REGEX.source, 'g')
  while ((match = regex.exec(text)) !== null) {
    const field = match[1]
    if (!seen.has(field)) {
      fields.push({ field })
      seen.add(field)
    }
  }

  return fields
}

/**
 * Get all unique merge field names from text
 */
export const getMergeFieldNames = (text: string): string[] => {
  return parseMergeFields(text).map((f) => f.field)
}

/**
 * Render merge fields with data
 */
export const renderMergeFields = (
  text: string,
  data: Record<string, string | undefined | null>,
): string => {
  return text.replace(MERGE_FIELD_REGEX, (match, field) => {
    const value = data[field]
    return value ?? ''
  })
}

/**
 * Render both spintax and merge fields
 */
export const renderEmail = (
  text: string,
  data: Record<string, string | undefined | null>,
): string => {
  // First render spintax
  const withSpintax = renderSpintax(text)
  // Then render merge fields
  return renderMergeFields(withSpintax, data)
}

/**
 * Build merge field data from lead and inbox
 */
export const buildMergeFieldData = (
  lead: {
    email: string
    firstName?: string | null
    lastName?: string | null
    company?: string | null
    phone?: string | null
    website?: string | null
    location?: string | null
    customFields?: Record<string, string>
  },
  inbox: {
    email: string
    displayName: string
  },
): Record<string, string> => {
  return {
    first_name: lead.firstName || '',
    last_name: lead.lastName || '',
    full_name: [lead.firstName, lead.lastName].filter(Boolean).join(' '),
    company: lead.company || '',
    email: lead.email,
    phone: lead.phone || '',
    website: lead.website || '',
    location: lead.location || '',
    sender_name: inbox.displayName,
    sender_email: inbox.email,
    sender_first_name: inbox.displayName.split(' ')[0] || '',
    ...(lead.customFields || {}),
  }
}

/**
 * Validate spintax syntax
 */
export const validateSpintax = (text: string): SpintaxValidationResult => {
  const errors: string[] = []

  // Check for nested spintax (not supported)
  if (NESTED_SPINTAX_REGEX.test(text)) {
    errors.push('Nested spintax is not supported')
  }

  // Check for unmatched braces
  let braceCount = 0
  let inSpintax = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    const nextChar = text[i + 1]

    // Skip merge fields (double braces)
    if (char === '{' && nextChar === '{') {
      i++ // Skip next char
      continue
    }
    if (char === '}' && nextChar === '}') {
      i++ // Skip next char
      continue
    }

    if (char === '{') {
      if (inSpintax) {
        errors.push(`Unexpected '{' at position ${i}`)
      }
      inSpintax = true
      braceCount++
    } else if (char === '}') {
      if (!inSpintax) {
        errors.push(`Unexpected '}' at position ${i}`)
      }
      inSpintax = false
      braceCount--
    }
  }

  if (braceCount !== 0) {
    errors.push('Unmatched braces in spintax')
  }

  // Check for empty spintax blocks
  const emptySpintaxRegex = /\{(\s*\|)*\s*\}/g
  if (emptySpintaxRegex.test(text)) {
    errors.push('Empty spintax block detected')
  }

  // Check for spintax with only one option (pointless)
  const blocks = parseSpintax(text)
  blocks.forEach((block, index) => {
    if (block.options.length === 1) {
      errors.push(`Spintax block ${index + 1} has only one option`)
    }
    if (block.options.some((opt) => opt === '')) {
      errors.push(`Spintax block ${index + 1} contains empty options`)
    }
  })

  return {
    isValid: errors.length === 0,
    errors,
  }
}

/**
 * Preview spintax with sample data
 */
export const previewSpintax = (
  subject: string,
  body: string,
  sampleData?: Record<string, string>,
): SpintaxPreviewResult => {
  // Default sample data if not provided
  const defaultSampleData: Record<string, string> = {
    first_name: 'John',
    last_name: 'Smith',
    full_name: 'John Smith',
    company: 'Acme Corp',
    email: 'john@example.com',
    phone: '+1 555-123-4567',
    website: 'www.acmecorp.com',
    location: 'New York, NY',
    sender_name: 'Sarah Johnson',
    sender_email: 'sarah@yourcompany.com',
    sender_first_name: 'Sarah',
  }

  const data = { ...defaultSampleData, ...sampleData }

  // Render the email
  const renderedSubject = renderEmail(subject, data)
  const renderedBody = renderEmail(body, data)

  // Count variations
  const subjectVariations = countVariations(subject)
  const bodyVariations = countVariations(body)
  const totalVariations = subjectVariations * bodyVariations

  // Get merge fields
  const subjectFields = getMergeFieldNames(subject)
  const bodyFields = getMergeFieldNames(body)
  const allFields = [...new Set([...subjectFields, ...bodyFields])]

  return {
    subject: renderedSubject,
    body: renderedBody,
    variationCount: totalVariations,
    mergeFields: allFields,
  }
}

/**
 * Generate all possible spintax variations (up to a limit)
 */
export const generateAllVariations = (
  text: string,
  maxVariations = 100,
): string[] => {
  const blocks = parseSpintax(text)
  if (blocks.length === 0) return [text]

  const totalVariations = countVariations(text)
  const limit = Math.min(totalVariations, maxVariations)

  const variations: string[] = []
  const indices = new Array(blocks.length).fill(0)

  for (let i = 0; i < limit; i++) {
    variations.push(renderSpintaxWithSelections(text, indices))

    // Increment indices (like counting in variable base)
    for (let j = blocks.length - 1; j >= 0; j--) {
      indices[j]++
      if (indices[j] < blocks[j].options.length) {
        break
      }
      indices[j] = 0
    }
  }

  return variations
}
