import net from 'node:net'
import tls from 'node:tls'
import dns from 'node:dns/promises'
import logger from '@/lib/logger'

/**
 * Proves a freshly built mail server actually works, before anything
 * irreversible happens to it.
 *
 * This is the gate in an IP rotation. Almost everything a bad rotation can cost
 * you happens after nameservers move: at that point mail for every domain is
 * being handed to the new box, and if it cannot accept, relay or authenticate,
 * delivery stops until DNS propagates back. So every property that can be
 * checked from outside gets checked here, while the old server is still
 * standing and rollback is free.
 *
 * Deliberately a black-box check over the wire rather than an inspection of the
 * config we just wrote. The provisioning code believing it configured Postfix
 * correctly is what is being tested.
 */

export interface PreflightCheck {
  id: string
  title: string
  passed: boolean
  observed: string
  /** A failure here must block the rotation rather than warn. */
  blocking: boolean
}

export interface PreflightResult {
  host: string
  ip: string
  checkedAt: string
  passed: boolean
  checks: PreflightCheck[]
}

const CONNECT_TIMEOUT_MS = 10_000

const check = (
  id: string,
  title: string,
  passed: boolean,
  observed: string,
  blocking = true,
): PreflightCheck => ({ id, title, passed, observed, blocking })

/** One SMTP conversation, returning every line the server sent. */
const smtpDialog = (
  host: string,
  port: number,
  commands: string[],
): Promise<string[]> =>
  new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port })
    const lines: string[] = []
    let queue = [...commands]

    socket.setTimeout(CONNECT_TIMEOUT_MS)
    socket.on('timeout', () => {
      socket.destroy()
      reject(new Error(`timeout after ${CONNECT_TIMEOUT_MS}ms`))
    })
    socket.on('error', reject)
    socket.on('data', (buffer) => {
      lines.push(buffer.toString())
      const next = queue.shift()
      if (next) {
        socket.write(`${next}\r\n`)
      } else {
        socket.end()
      }
    })
    socket.on('close', () => resolve(lines))
  })

const tlsCertificate = (host: string, port: number) =>
  new Promise<tls.PeerCertificate | null>((resolve) => {
    const socket = net.createConnection({ host, port })
    socket.setTimeout(CONNECT_TIMEOUT_MS)
    socket.on('timeout', () => {
      socket.destroy()
      resolve(null)
    })
    socket.on('error', () => resolve(null))

    let greeted = false
    socket.on('data', (buffer) => {
      const text = buffer.toString()
      if (!greeted) {
        greeted = true
        socket.write('EHLO preflight.invalid\r\n')
        return
      }
      if (text.includes('STARTTLS') || /^250[ -]/.test(text)) {
        socket.write('STARTTLS\r\n')
        return
      }
      if (text.startsWith('220')) {
        const secured = tls.connect(
          { socket, servername: host, rejectUnauthorized: false },
          () => {
            const cert = secured.getPeerCertificate()
            secured.end()
            resolve(cert && Object.keys(cert).length > 0 ? cert : null)
          },
        )
        secured.on('error', () => resolve(null))
      }
    })
  })

export const runMailServerPreflight = async (
  host: string,
  ip: string,
): Promise<PreflightResult> => {
  const checks: PreflightCheck[] = []

  // 1. Forward-confirmed reverse DNS. A hard Gmail requirement.
  try {
    const names = await dns.reverse(ip)
    const ptr = names[0]
    const forward = ptr ? await dns.resolve4(ptr).catch(() => []) : []
    const confirmed = Boolean(ptr) && forward.includes(ip)
    checks.push(
      check(
        'ptr',
        'Reverse DNS forward-confirms',
        confirmed,
        ptr
          ? `${ip} -> ${ptr} -> ${forward.join(', ') || 'no A record'}`
          : `no PTR for ${ip}`,
      ),
    )
  } catch (error) {
    checks.push(
      check(
        'ptr',
        'Reverse DNS forward-confirms',
        false,
        String(error).slice(0, 120),
      ),
    )
  }

  // 2. Port 25 reachable and greeting with the right hostname. Many providers
  //    block outbound 25 silently, which is not discoverable from config.
  try {
    const lines = await smtpDialog(host, 25, ['EHLO preflight.invalid', 'QUIT'])
    const banner = lines[0]?.trim() ?? ''
    checks.push(
      check(
        'smtp_25',
        'Port 25 accepts connections',
        banner.startsWith('220'),
        banner.slice(0, 120) || 'no banner',
      ),
    )
    checks.push(
      check(
        'banner_hostname',
        'Banner announces the correct hostname',
        banner.includes(host),
        banner.includes(host) ? host : `banner does not contain ${host}`,
      ),
    )
    // Leaking "Postfix (Ubuntu)" is fingerprinting, not a delivery fault.
    checks.push(
      check(
        'banner_clean',
        'Banner does not leak the OS build',
        !/ubuntu|debian/i.test(banner),
        /ubuntu|debian/i.test(banner)
          ? 'banner names the distribution'
          : 'clean',
        false,
      ),
    )

    const ehlo = lines.join(' ')
    checks.push(
      check(
        'starttls',
        'STARTTLS offered',
        /STARTTLS/i.test(ehlo),
        /STARTTLS/i.test(ehlo) ? 'offered' : 'not advertised',
      ),
    )
    checks.push(
      check(
        'vrfy_disabled',
        'VRFY disabled',
        !/\bVRFY\b/i.test(ehlo),
        /\bVRFY\b/i.test(ehlo) ? 'VRFY is advertised' : 'disabled',
        false,
      ),
    )
  } catch (error) {
    checks.push(
      check(
        'smtp_25',
        'Port 25 accepts connections',
        false,
        String(error).slice(0, 120),
      ),
    )
  }

  // 3. Open-relay test. Stops at RCPT TO — DATA is never sent, so no mail can
  //    leave. An open relay is burned within hours of going live.
  try {
    const lines = await smtpDialog(host, 25, [
      'EHLO preflight.invalid',
      'MAIL FROM:<preflight@preflight.invalid>',
      'RCPT TO:<relay-test@gmail.com>',
      'QUIT',
    ])
    const transcript = lines.join(' ')
    const denied = /relay access denied|5\.7\.1|554|454/i.test(transcript)
    checks.push(
      check(
        'relay_denied',
        'Relay denied for unauthenticated senders',
        denied,
        denied ? 'denied as expected' : 'ACCEPTED — this is an open relay',
      ),
    )
  } catch (error) {
    checks.push(
      check(
        'relay_denied',
        'Relay denied for unauthenticated senders',
        false,
        String(error).slice(0, 120),
      ),
    )
  }

  // 4. Submission requires TLS before auth.
  try {
    const lines = await smtpDialog(host, 587, [
      'EHLO preflight.invalid',
      'MAIL FROM:<preflight@preflight.invalid>',
      'QUIT',
    ])
    const transcript = lines.join(' ')
    const enforced = /must issue a starttls command first|530/i.test(transcript)
    checks.push(
      check(
        'submission_tls',
        'Submission (587) requires STARTTLS',
        enforced,
        enforced ? 'enforced' : 'accepted plaintext MAIL FROM',
      ),
    )
  } catch (error) {
    checks.push(
      check(
        'submission_tls',
        'Submission (587) requires STARTTLS',
        false,
        String(error).slice(0, 120),
      ),
    )
  }

  // 5. Certificate is valid, in date, and for this host.
  try {
    const cert = await tlsCertificate(host, 25)
    if (!cert) {
      checks.push(
        check(
          'tls_cert',
          'TLS certificate valid for this host',
          false,
          'no certificate presented',
        ),
      )
    } else {
      const now = Date.now()
      const notAfter = new Date(cert.valid_to).getTime()
      const subject = String(cert.subject?.CN ?? '')
      const altNames = String(cert.subjectaltname ?? '')
      const matches = subject === host || altNames.includes(host)
      const inDate = notAfter > now
      checks.push(
        check(
          'tls_cert',
          'TLS certificate valid for this host',
          matches && inDate,
          `CN=${subject || 'none'} expires ${cert.valid_to}${matches ? '' : ' (hostname mismatch)'}${inDate ? '' : ' (EXPIRED)'}`,
        ),
      )
    }
  } catch (error) {
    checks.push(
      check(
        'tls_cert',
        'TLS certificate valid for this host',
        false,
        String(error).slice(0, 120),
      ),
    )
  }

  // 6. IMAP is up, since mailboxes are read over it and the unibox depends on it.
  try {
    const reachable = await new Promise<boolean>((resolve) => {
      const socket = net.createConnection({ host, port: 993 })
      socket.setTimeout(CONNECT_TIMEOUT_MS)
      socket.on('connect', () => {
        socket.destroy()
        resolve(true)
      })
      socket.on('timeout', () => {
        socket.destroy()
        resolve(false)
      })
      socket.on('error', () => resolve(false))
    })
    checks.push(
      check(
        'imaps',
        'IMAPS (993) reachable',
        reachable,
        reachable ? 'reachable' : 'no connection',
      ),
    )
  } catch (error) {
    checks.push(
      check(
        'imaps',
        'IMAPS (993) reachable',
        false,
        String(error).slice(0, 120),
      ),
    )
  }

  const blockingFailures = checks.filter((c) => !c.passed && c.blocking)
  const passed = blockingFailures.length === 0

  logger.info(
    { host, ip, passed, failed: blockingFailures.map((c) => c.id) },
    'Mail server preflight complete',
  )

  return {
    host,
    ip,
    checkedAt: new Date().toISOString(),
    passed,
    checks,
  }
}
