/**
 * Tracks mail servers whose submission ports this backend cannot reach.
 *
 * Railway blocks outbound 25/465/587, so a direct SMTP attempt exhausts the
 * connection timeout against every host/port pair — around a minute — before
 * any fallback runs. That cost is paid per mailbox on a health scan and per
 * message on a send, which is why a "test send" appeared to hang.
 *
 * Both the probe and send paths consult this, so the first attempt against a
 * server discovers the block and everything after it goes straight to the SSH
 * relay.
 *
 * Deliberately in-process and short-lived: egress can change with a redeploy or
 * a platform policy change, so the assumption re-verifies regularly rather than
 * becoming sticky state that hides a real recovery.
 */
const BLOCK_TTL_MS = 10 * 60 * 1000

const blockedUntil = new Map<string, number>()

export function markDirectSmtpEgressBlocked(serverId: string): void {
  blockedUntil.set(serverId, Date.now() + BLOCK_TTL_MS)
}

export function clearDirectSmtpEgressBlocked(serverId: string): void {
  blockedUntil.delete(serverId)
}

export function isDirectSmtpEgressBlocked(serverId: string): boolean {
  const until = blockedUntil.get(serverId)
  if (!until) return false

  if (until <= Date.now()) {
    blockedUntil.delete(serverId)
    return false
  }

  return true
}
