import ssh2 from 'ssh2'
import type { ParsedKey } from 'ssh2'

const sshUtils = ssh2.utils

const normalizeParsedKey = (parsed: unknown): ParsedKey | null => {
  if (parsed instanceof Error) return null
  if (Array.isArray(parsed)) {
    return normalizeParsedKey(parsed[0])
  }
  if (
    parsed &&
    typeof parsed === 'object' &&
    'getPublicSSH' in parsed &&
    typeof (parsed as ParsedKey).getPublicSSH === 'function'
  ) {
    return parsed as ParsedKey
  }

  return null
}

export function derivePublicSshKeyFromPrivateKey(
  privateKey?: string | null,
): string | null {
  const trimmed = privateKey?.trim()
  if (!trimmed) return null

  const candidates = [Buffer.from(trimmed, 'base64').toString('utf8'), trimmed]
  for (const candidate of candidates) {
    const parsed = normalizeParsedKey(sshUtils.parseKey(candidate))
    const publicKey = parsed?.getPublicSSH().toString().trim()
    if (publicKey) return publicKey
  }

  return null
}
