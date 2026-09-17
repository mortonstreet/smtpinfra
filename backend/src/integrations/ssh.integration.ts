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

    const finish = (
      outcome: () => void,
    ) => {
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
