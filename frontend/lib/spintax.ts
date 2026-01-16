// Spintax pattern: {option1|option2|option3}
const SPINTAX_REGEX = /\{([^{}]+)\}/g;

// Merge field pattern: {{field_name}}
const MERGE_FIELD_REGEX = /\{\{(\w+)\}\}/g;

// Nested spintax pattern (for validation)
const NESTED_SPINTAX_REGEX = /\{[^{}]*\{/;

interface SpintaxBlock {
  original: string;
  options: string[];
  start: number;
  end: number;
}

interface SpintaxValidationResult {
  isValid: boolean;
  errors: string[];
}

interface SpintaxPreviewResult {
  subject: string;
  body: string;
  variationCount: number;
  mergeFields: string[];
}

/**
 * Parse spintax blocks from text with positions
 */
export function parseSpintax(text: string): SpintaxBlock[] {
  const blocks: SpintaxBlock[] = [];
  let match;

  const regex = new RegExp(SPINTAX_REGEX.source, 'g');
  while ((match = regex.exec(text)) !== null) {
    blocks.push({
      original: match[0],
      options: match[1].split('|').map((s) => s.trim()),
      start: match.index,
      end: match.index + match[0].length,
    });
  }

  return blocks;
}

/**
 * Count unique spintax variations
 */
export function countVariations(text: string): number {
  const blocks = parseSpintax(text);
  if (blocks.length === 0) return 1;

  return blocks.reduce((count, block) => count * block.options.length, 1);
}

/**
 * Render spintax with random selection
 */
export function renderSpintax(text: string): string {
  return text.replace(SPINTAX_REGEX, (_, options) => {
    const choices = options.split('|').map((s: string) => s.trim());
    return choices[Math.floor(Math.random() * choices.length)];
  });
}

/**
 * Get all unique merge field names from text
 */
export function getMergeFieldNames(text: string): string[] {
  const fields: string[] = [];
  const seen = new Set<string>();
  let match;

  const regex = new RegExp(MERGE_FIELD_REGEX.source, 'g');
  while ((match = regex.exec(text)) !== null) {
    const field = match[1];
    if (!seen.has(field)) {
      fields.push(field);
      seen.add(field);
    }
  }

  return fields;
}

/**
 * Render merge fields with data
 */
export function renderMergeFields(
  text: string,
  data: Record<string, string | undefined | null>
): string {
  return text.replace(MERGE_FIELD_REGEX, (_, field) => {
    const value = data[field];
    return value ?? '';
  });
}

/**
 * Render both spintax and merge fields
 */
export function renderEmail(
  text: string,
  data: Record<string, string | undefined | null>
): string {
  const withSpintax = renderSpintax(text);
  return renderMergeFields(withSpintax, data);
}

/**
 * Validate spintax syntax
 */
export function validateSpintax(text: string): SpintaxValidationResult {
  const errors: string[] = [];

  // Check for nested spintax (not supported)
  if (NESTED_SPINTAX_REGEX.test(text)) {
    errors.push('Nested spintax is not supported');
  }

  // Check for unmatched braces
  let inSpintax = false;
  let braceCount = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    // Skip merge fields (double braces)
    if (char === '{' && nextChar === '{') {
      i++;
      continue;
    }
    if (char === '}' && nextChar === '}') {
      i++;
      continue;
    }

    if (char === '{') {
      if (inSpintax) {
        errors.push(`Unexpected '{' at position ${i}`);
      }
      inSpintax = true;
      braceCount++;
    } else if (char === '}') {
      if (!inSpintax) {
        errors.push(`Unexpected '}' at position ${i}`);
      }
      inSpintax = false;
      braceCount--;
    }
  }

  if (braceCount !== 0) {
    errors.push('Unmatched braces in spintax');
  }

  // Check for empty spintax blocks
  const emptySpintaxRegex = /\{(\s*\|)*\s*\}/g;
  if (emptySpintaxRegex.test(text)) {
    errors.push('Empty spintax block detected');
  }

  // Check for spintax with only one option (pointless)
  const blocks = parseSpintax(text);
  blocks.forEach((block, index) => {
    if (block.options.length === 1) {
      errors.push(`Spintax block ${index + 1} has only one option`);
    }
    if (block.options.some((opt) => opt === '')) {
      errors.push(`Spintax block ${index + 1} contains empty options`);
    }
  });

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Preview spintax with sample data
 */
export function previewSpintax(
  subject: string,
  body: string,
  sampleData?: Record<string, string>
): SpintaxPreviewResult {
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
  };

  const data = { ...defaultSampleData, ...sampleData };

  const renderedSubject = renderEmail(subject, data);
  const renderedBody = renderEmail(body, data);

  const subjectVariations = countVariations(subject);
  const bodyVariations = countVariations(body);
  const totalVariations = subjectVariations * bodyVariations;

  const subjectFields = getMergeFieldNames(subject);
  const bodyFields = getMergeFieldNames(body);
  const allFields = [...new Set([...subjectFields, ...bodyFields])];

  return {
    subject: renderedSubject,
    body: renderedBody,
    variationCount: totalVariations,
    mergeFields: allFields,
  };
}

/**
 * Insert spintax at cursor position in a string
 */
export function insertSpintaxAtCursor(
  text: string,
  cursorPosition: number,
  options: string[]
): { newText: string; newCursorPosition: number } {
  const spintax = `{${options.join('|')}}`;
  const newText = text.slice(0, cursorPosition) + spintax + text.slice(cursorPosition);
  return {
    newText,
    newCursorPosition: cursorPosition + spintax.length,
  };
}

/**
 * Insert merge field at cursor position
 */
export function insertMergeFieldAtCursor(
  text: string,
  cursorPosition: number,
  fieldName: string
): { newText: string; newCursorPosition: number } {
  const mergeField = `{{${fieldName}}}`;
  const newText = text.slice(0, cursorPosition) + mergeField + text.slice(cursorPosition);
  return {
    newText,
    newCursorPosition: cursorPosition + mergeField.length,
  };
}

/**
 * Available merge fields with descriptions
 */
export const MERGE_FIELDS = [
  { name: 'first_name', label: 'First Name', description: "Recipient's first name" },
  { name: 'last_name', label: 'Last Name', description: "Recipient's last name" },
  { name: 'full_name', label: 'Full Name', description: "Recipient's full name" },
  { name: 'company', label: 'Company', description: "Recipient's company" },
  { name: 'email', label: 'Email', description: "Recipient's email" },
  { name: 'phone', label: 'Phone', description: "Recipient's phone number" },
  { name: 'website', label: 'Website', description: "Recipient's website" },
  { name: 'location', label: 'Location', description: "Recipient's location" },
  { name: 'sender_name', label: 'Sender Name', description: 'Your full name' },
  { name: 'sender_email', label: 'Sender Email', description: 'Your email address' },
  { name: 'sender_first_name', label: 'Sender First Name', description: 'Your first name' },
] as const;

/**
 * Common spintax examples for quick insertion
 */
export const SPINTAX_EXAMPLES = [
  { label: 'Greeting', template: '{Hi|Hello|Hey}' },
  { label: 'Closing', template: '{Best|Thanks|Cheers|Regards}' },
  { label: 'Call to action', template: '{Let me know|Tell me|Share}' },
  { label: 'Time reference', template: '{today|this week|soon}' },
] as const;
