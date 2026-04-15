import { Client } from 'ssh2'
import { config } from '@/config'
import logger from '@/lib/logger'

export interface SshTarget {
  host: string
  port?: number
  username?: string
}

/**
 * Execute a command on a remote server via SSH.
 * Connects as the `provision` user using the private key from SSH_PROVISION_PRIVATE_KEY env var.
 */
export async function execSsh(
  target: SshTarget,
  command: string,
): Promise<{ stdout: string; stderr: string; code: number }> {
  const privateKey = config.ssh?.provisionPrivateKey
  if (!privateKey) {
    throw new Error(
      'SSH_PROVISION_PRIVATE_KEY is not set — cannot run provisioning over SSH',
    )
  }

  // Key is stored base64-encoded in env
  const keyBuffer = Buffer.from(privateKey, 'base64')

  return new Promise((resolve, reject) => {
    const conn = new Client()
    let stdout = ''
    let stderr = ''

    conn
      .on('ready', () => {
        logger.debug(
          { host: target.host, command },
          'SSH connection ready, executing command',
        )
        conn.exec(command, (err, stream) => {
          if (err) {
            conn.end()
            return reject(err)
          }

          stream
            .on('close', (code: number) => {
              conn.end()
              resolve({ stdout: stdout.trim(), stderr: stderr.trim(), code })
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
        logger.error({ host: target.host, error: err.message }, 'SSH error')
        reject(err)
      })
      .connect({
        host: target.host,
        port: target.port ?? 22,
        username: target.username ?? 'provision',
        privateKey: keyBuffer,
        readyTimeout: 10000,
      })
  })
}
