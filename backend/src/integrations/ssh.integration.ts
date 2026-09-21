import { Client } from 'ssh2'
import { config } from '@/config'
import logger from '@/lib/logger'

export interface SshTarget {
  host: string
  port?: number
  username?: string
}

/** How long a single remote command may run before it is abandoned. */
const DEFAULT_EXEC_TIMEOUT_MS = 120_000

/**
 * Execute a command on a remote server via SSH.
 * Connects as the `provision` user using the private key from SSH_PROVISION_PRIVATE_KEY env var.
 *
 * Bounded in two ways that `readyTimeout` alone does not cover. That option
 * only limits the handshake; once connected, a command whose stream never
 * closes leaves the promise pending forever. And without keepalives a peer
 * that has silently gone away is not noticed until the OS resets the socket.
 *
 * Both mattered: creating 360 mailboxes stalled for 15 minutes on a single
 * host before the kernel gave up with ECONNRESET, by which time the Postgres
 * connection had gone idle and been reaped too. One unresponsive host must
 * cost one command, not the whole run.
 */
export async function execSsh(
  target: SshTarget,
  command: string,
  options: { timeoutMs?: number; retries?: number } = {},
): Promise<{ stdout: string; stderr: string; code: number }> {
  const retries = options.retries ?? DEFAULT_CONNECT_RETRIES
  let lastError: unknown

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await execSshOnce(target, command, options)
    } catch (error) {
      lastError = error
      if (attempt === retries || !isRetryableSshError(error)) break

      // Linear, not exponential. These are single-packet resets on an
      // otherwise healthy host, not a queue we are overwhelming, and a long
      // backoff would only stretch a 77-domain rotation.
      const delay = 2000 * (attempt + 1)
      logger.warn(
        {
          host: target.host,
          attempt: attempt + 1,
          retries,
          err: error instanceof Error ? error.message : String(error),
        },
        'SSH failed on a transient error, retrying',
      )
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }

  throw lastError
}

/**
 * How many times to re-attempt a connection-level failure.
 *
 * Measured on a live 77-domain rotation: six domains failed, and three of them
 * were a single ECONNRESET against a host that was reachable before and after.
 * One dropped packet should not cost a domain its DNS provisioning.
 */
const DEFAULT_CONNECT_RETRIES = 2

/**
 * Whether an SSH failure is worth another attempt.
 *
 * Deliberately narrow, on two counts.
 *
 * Authentication failures are never retried. Repeating a failed auth is
 * exactly what trips the sshd fail2ban jail these hosts run — five attempts in
 * ten minutes earns a one-hour ban — so a retry there would convert a
 * misconfigured key into an outage across every later domain in the run.
 *
 * Timeouts are not retried either. The timeout is 120s and fires only after
 * the command has been accepted and is running, so re-issuing it would run a
 * remote command a second time while the first may still be executing. The
 * provisioning commands are written to be idempotent, but "probably idempotent"
 * is not a good enough reason to double-apply a change to a live mail server.
 */
export function isRetryableSshError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  const message = error instanceof Error ? error.message : String(error ?? '')

  if (
    /authentication|All configured authentication methods failed/i.test(message)
  ) {
    return false
  }
  if (/timed out after/i.test(message)) return false

  if (
    code &&
    [
      'ECONNRESET',
      'ETIMEDOUT',
      'ECONNREFUSED',
      'EHOSTUNREACH',
      'EPIPE',
    ].includes(code)
  ) {
    return true
  }
  return /ECONNRESET|ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH|EPIPE|Timed out while waiting for handshake/i.test(
    message,
  )
}

async function execSshOnce(
  target: SshTarget,
  command: string,
  options: { timeoutMs?: number } = {},
): Promise<{ stdout: string; stderr: string; code: number }> {
  const privateKey = config.ssh?.provisionPrivateKey
  if (!privateKey) {
    throw new Error(
      'SSH_PROVISION_PRIVATE_KEY is not set — cannot run provisioning over SSH',
    )
  }

  // Key is stored base64-encoded in env
  const keyBuffer = Buffer.from(privateKey, 'base64')

  const timeoutMs = options.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS

  return new Promise((resolve, reject) => {
    const conn = new Client()
    let stdout = ''
    let stderr = ''
    let settled = false

    const finish = (outcome: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        conn.end()
      } catch {
        // Already closed; nothing to do.
      }
      outcome()
    }

    const timer = setTimeout(() => {
      finish(() =>
        reject(
          new Error(
            `SSH command timed out after ${timeoutMs}ms on ${target.host}: ${command.slice(0, 80)}`,
          ),
        ),
      )
    }, timeoutMs)

    conn
      .on('ready', () => {
        logger.debug(
          { host: target.host, command },
          'SSH connection ready, executing command',
        )
        conn.exec(command, (err, stream) => {
          if (err) {
            return finish(() => reject(err))
          }

          stream
            .on('close', (code: number) => {
              finish(() =>
                resolve({
                  stdout: stdout.trim(),
                  stderr: stderr.trim(),
                  code,
                }),
              )
            })
            .on('data', (data: Buffer) => {
              stdout += data.toString()
            })
            .stderr.on('data', (data: Buffer) => {
              stderr += data.toString()
            })
        })
      })
      .on('error', (err) => {
        logger.error({ host: target.host, err }, 'SSH error')
        finish(() => reject(err))
      })
      .connect({
        host: target.host,
        port: target.port ?? 22,
        username: target.username ?? 'provision',
        privateKey: keyBuffer,
        readyTimeout: 10000,
        // Notice a peer that has gone away in ~30s rather than waiting for the
        // kernel's TCP timeout, which took 15 minutes here.
        keepaliveInterval: 10_000,
        keepaliveCountMax: 3,
      })
  })
}
