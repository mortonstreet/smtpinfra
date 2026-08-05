/**
 * Local stand-in for the Contabo API, so the provisioning flow can be exercised
 * end to end without purchasing a real (non-refundable) instance.
 *
 *   node backend/mocks/contabo-server.mjs
 *
 * Then point the backend at it:
 *   CONTABO_API_BASE_URL=http://localhost:877
 *   CONTABO_AUTH_URL=http://localhost:877/auth/token
 *
 * It deliberately reports `provisioning` for the first few polls so the worker's
 * waiting path is actually exercised rather than skipped.
 */
import { createServer } from 'http'

const PORT = Number(process.env.MOCK_CONTABO_PORT || 877)
// How many polls an instance stays in `provisioning` before flipping to running.
const PROVISIONING_POLLS = Number(process.env.MOCK_CONTABO_PROVISIONING_POLLS || 2)
// Seeded to match CONTABO_DEFAULT_SSH_KEY_IDS in backend/.env. The mock used to
// seed secretId 1, which meant every default-configured run failed preflight with
// "Contabo SSH secret not found: 439897" — a confusing error about a real
// credential, caused purely by the mock disagreeing with the env it stands in for.
const SSH_SECRET_ID = Number(process.env.MOCK_CONTABO_SSH_SECRET_ID || 439897)

const state = {
  nextInstanceId: 200001,
  instances: new Map(),
  ptrRecords: new Map(),
  secrets: [
    {
      secretId: SSH_SECRET_ID,
      name: 'smtpinfra-provision',
      type: 'ssh',
      value:
        'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKeyForLocalTestingOnly000000000000 smtpinfra-mock',
    },
  ],
}

const json = (res, status, body) => {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

const envelope = (data) => ({
  data: Array.isArray(data) ? data : [data],
  _links: { self: '/mock' },
})

const readBody = (req) =>
  new Promise((resolve) => {
    let raw = ''
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        resolve({ _raw: raw })
      }
    })
  })

const allocateIps = (instanceId) => {
  const octet = instanceId % 250
  return {
    v4: { ip: `203.0.113.${octet}`, netmaskCidr: 24, gateway: '203.0.113.1' },
    v6: {
      ip: `2001:db8:cafe::${octet.toString(16)}`,
      netmaskCidr: 64,
      gateway: '2001:db8:cafe::1',
    },
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  const path = url.pathname
  const method = req.method || 'GET'
  const body = method === 'GET' || method === 'DELETE' ? {} : await readBody(req)

  console.log(`[mock-contabo] ${method} ${path}`)

  // ---- OAuth2 password grant ----
  if (path === '/auth/token') {
    return json(res, 200, {
      access_token: 'mock-access-token',
      expires_in: 300,
      token_type: 'Bearer',
    })
  }

  // Test helpers, deliberately outside the auth gate.
  if (path === '/__state') {
    return json(res, 200, {
      instances: [...state.instances.values()],
      ptrRecords: Object.fromEntries(state.ptrRecords),
    })
  }

  if (path === '/__reset') {
    state.instances.clear()
    state.ptrRecords.clear()
    state.nextInstanceId = 200001
    return json(res, 200, { reset: true })
  }

  // Everything below requires a bearer token, matching the real API.
  const auth = req.headers.authorization || ''
  if (!auth.startsWith('Bearer ')) {
    return json(res, 401, { message: 'Unauthorized' })
  }
  if (!req.headers['x-request-id']) {
    return json(res, 400, { message: 'x-request-id header is required' })
  }

  // ---- Secrets ----
  // The live LIST endpoint omits `value` — only the detail endpoint returns the
  // public key. Mirrored so the code that re-fetches each secret stays covered.
  if (path === '/v1/secrets' && method === 'GET') {
    const type = url.searchParams.get('type')
    const rows = type ? state.secrets.filter((s) => s.type === type) : state.secrets
    return json(
      res,
      200,
      envelope(rows.map(({ value: _omitted, ...rest }) => rest)),
    )
  }

  const secretMatch = path.match(/^\/v1\/secrets\/(\d+)$/)
  if (secretMatch && method === 'GET') {
    const secret = state.secrets.find((s) => s.secretId === Number(secretMatch[1]))
    if (!secret) return json(res, 404, { message: 'Secret not found' })
    return json(res, 200, envelope(secret))
  }

  if (path === '/v1/secrets' && method === 'POST') {
    const secret = {
      // Max + 1, not length + 1: the seeded secret uses a real-world ID, so
      // counting would hand out an ID that already exists.
      secretId: Math.max(0, ...state.secrets.map((s) => s.secretId)) + 1,
      name: body.name,
      type: body.type || 'ssh',
      value: body.value,
    }
    state.secrets.push(secret)
    return json(res, 201, envelope(secret))
  }

  // ---- Products / images (preflight lookups) ----
  if (path === '/v1/compute/images') {
    // Real IDs and ordering taken from the live catalogue. The variant images
    // come FIRST on purpose: a naive substring match returns ubuntu-24.04-cpanel
    // instead of ubuntu-24.04, which would install cPanel onto a paid instance
    // and break the mail stack. This ordering keeps that regression covered.
    return json(
      res,
      200,
      envelope([
        {
          imageId: 'c0200107-cc26-4776-9775-1942841a473c',
          name: 'ubuntu-24.04-cpanel',
          osType: 'Linux',
          version: '24.04-cpanel',
          standardImage: true,
        },
        {
          imageId: 'ab0751ce-49ff-4fd0-b919-2479b7c71fdb',
          name: 'ubuntu-24.04-plesk',
          osType: 'Linux',
          version: '24.04-plesk',
          standardImage: true,
        },
        {
          imageId: 'f04f4944-156e-49fb-af07-420bce3ea51c',
          name: 'ubuntu-24.04-cuda',
          osType: 'Linux',
          version: '24.04-cuda',
          standardImage: true,
        },
        {
          imageId: 'd64d5c6c-9dda-4e38-8174-0ee282474d8a',
          name: 'ubuntu-24.04',
          osType: 'Linux',
          version: '24.04',
          standardImage: true,
        },
        {
          imageId: 'afecbb85-e2fc-46f0-9684-b46b1faf00bb',
          name: 'ubuntu-22.04',
          osType: 'Linux',
          version: '22.04',
          standardImage: true,
        },
      ]),
    )
  }

  // ---- Instances ----
  if (path === '/v1/compute/instances' && method === 'POST') {
    // The live API restricts displayName to letters, numbers, spaces and
    // hyphens. This mock used to echo whatever it was given, so it happily
    // accepted the generated hostname — which always contains dots — and every
    // mock run passed while every real purchase was rejected with
    // 400 "Only numbers, letters, spaces and - allowed."
    //
    // A mock that is more permissive than the thing it stands in for does not
    // just fail to catch bugs, it actively certifies them. Mirror the rule.
    if (body.displayName && !/^[A-Za-z0-9 -]+$/.test(body.displayName)) {
      console.log(
        `[mock-contabo] REJECTED create: invalid displayName ${JSON.stringify(body.displayName)}`,
      )
      return json(res, 400, {
        statusCode: 400,
        message: 'Only numbers, letters, spaces and - allowed.',
      })
    }

    const instanceId = state.nextInstanceId++
    const instance = {
      instanceId,
      name: `vmi${instanceId}`,
      displayName: body.displayName,
      region: body.region,
      productId: body.productId,
      imageId: body.imageId,
      status: 'provisioning',
      ipConfig: allocateIps(instanceId),
      sshKeys: body.sshKeys || [],
      createdDate: new Date().toISOString(),
      _pollCount: 0,
      _userData: body.userData,
      _period: body.period,
      _cancelled: false,
    }
    state.instances.set(instanceId, instance)
    console.log(
      `[mock-contabo] PURCHASED instance ${instanceId} for ${body.period} month(s) — userData ${
        body.userData ? `${body.userData.length} bytes` : 'MISSING'
      }`,
    )
    return json(res, 201, envelope(instance))
  }

  if (path === '/v1/compute/instances' && method === 'GET') {
    return json(res, 200, envelope([...state.instances.values()]))
  }

  const instanceMatch = path.match(/^\/v1\/compute\/instances\/(\d+)$/)
  if (instanceMatch) {
    const id = Number(instanceMatch[1])
    const instance = state.instances.get(id)
    if (!instance) return json(res, 404, { message: 'Instance not found' })

    if (method === 'GET') {
      instance._pollCount += 1
      if (
        instance.status === 'provisioning' &&
        instance._pollCount > PROVISIONING_POLLS
      ) {
        instance.status = 'running'
        console.log(`[mock-contabo] instance ${id} is now running`)
      }
      return json(res, 200, envelope(instance))
    }

    if (method === 'PUT') {
      // Reinstall — free retry path.
      instance.status = 'provisioning'
      instance._pollCount = 0
      instance._userData = body.userData
      console.log(`[mock-contabo] REINSTALLED instance ${id} (no extra charge)`)
      return json(res, 200, envelope(instance))
    }
  }

  const cancelMatch = path.match(/^\/v1\/compute\/instances\/(\d+)\/cancel$/)
  if (cancelMatch && method === 'POST') {
    const id = Number(cancelMatch[1])
    const instance = state.instances.get(id)
    if (!instance) return json(res, 404, { message: 'Instance not found' })
    instance._cancelled = true
    console.log(
      `[mock-contabo] CANCELLED instance ${id} — billing would stop at end of term`,
    )
    return json(res, 200, envelope(instance))
  }

  // ---- PTR records ----
  // The live API 404s every reverse-DNS path, so the default mirrors that.
  // Set MOCK_CONTABO_PTR_SUPPORTED=true to exercise the success branch.
  if (path.startsWith('/v1/dns/ptr') && process.env.MOCK_CONTABO_PTR_SUPPORTED !== 'true') {
    // Live behaviour: the singular /v1/dns/ptr 404s, the correct plural
    // /v1/dns/ptrs routes but returns 500 (Contabo-side service failure).
    if (path.startsWith('/v1/dns/ptrs')) {
      return json(res, 500, {
        statusCode: 500,
        message: 'Internal Server Error, retry or contact support',
      })
    }
    return json(res, 404, { message: `Cannot ${method} ${path}`, statusCode: 404 })
  }

  // Mirrors the real spec's IPv4/IPv6 asymmetry:
  //   IPv4 -> PUT /v1/dns/ptrs/{ip} only (a record always pre-exists)
  //   IPv6 -> POST /v1/dns/ptrs to create; PUT to edit
  // POST with an IPv4 address is rejected, as the API documents it IPv6-only.
  const ptrPathMatch = path.match(/^\/v1\/dns\/ptrs\/(.+)$/)

  if (ptrPathMatch && (method === 'PUT' || method === 'GET' || method === 'DELETE')) {
    const ip = decodeURIComponent(ptrPathMatch[1])
    if (method === 'PUT') {
      if (!body.ptr) return json(res, 400, { message: 'ptr is required' })
      state.ptrRecords.set(ip, body.ptr)
      console.log(`[mock-contabo] PTR (edit) ${ip} -> ${body.ptr}`)
      res.writeHead(204); return res.end()   // real API returns 204 No Content
    }
    if (method === 'GET') {
      const ptr = state.ptrRecords.get(ip)
      if (!ptr) return json(res, 404, { message: 'PTR not found' })
      return json(res, 200, envelope({ ip, ptr, ttl: 86400 }))
    }
    if (!ip.includes(':')) {
      return json(res, 400, { message: 'Only IPv6 PTR records can be deleted' })
    }
    state.ptrRecords.delete(ip)
    res.writeHead(204); return res.end()
  }

  if (path === '/v1/dns/ptrs' && method === 'POST') {
    const ip = body.ip
    if (!ip || !body.ptr || !body.ttl) {
      return json(res, 400, { message: 'ip, ptr and ttl are required' })
    }
    if (!String(ip).includes(':')) {
      return json(res, 400, { message: 'Only IPv6 PTR records can be created' })
    }
    if (Number(body.ttl) < 14400) {
      return json(res, 400, { message: 'ttl must be at least 14400' })
    }
    state.ptrRecords.set(ip, body.ptr)
    console.log(`[mock-contabo] PTR (create) ${ip} -> ${body.ptr}`)
    return json(res, 200, envelope({ ip, ptr: body.ptr, ttl: body.ttl }))
  }

  return json(res, 404, { message: `No mock route for ${method} ${path}` })
})

server.listen(PORT, () => {
  console.log(`[mock-contabo] listening on http://localhost:${PORT}`)
  console.log(`[mock-contabo] set CONTABO_API_BASE_URL=http://localhost:${PORT}`)
  console.log(`[mock-contabo] set CONTABO_AUTH_URL=http://localhost:${PORT}/auth/token`)
})
