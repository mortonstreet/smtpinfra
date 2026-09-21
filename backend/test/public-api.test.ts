import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createFakeHttp, type FakeHttp } from '@/lib/http'
import { createSmartleadClient } from '@/integrations/smartlead.integration'
import { createHetznerClient } from '@/integrations/hetzner.integration'
import { createPublicApiRouter } from '@/api/routes/public-api'
import type {
  PublicApiDeps,
  PublicApiStore,
  SendableInbox,
  UnsendableInbox,
} from '@/services/public-api.service'

/**
 * The public API, driven end to end over a real socket with every external
 * dependency faked.
 *
 * This is the thing the rest of the suite cannot do. `rotation-steps.test.ts`
 * opens by explaining why it reimplements the logic instead of importing it:
 * "every step talks to SSH, Smartlead, DNS and the database, so testing them
 * end to end would be testing the mocks." That is true of code that reaches for
 * its collaborators through module-scope imports, and stops being true the
 * moment they arrive as arguments.
 *
 * So nothing here is reimplemented. The requests go over HTTP to the real
 * Express router, through the real zod schemas, into the real orchestration
 * service, into the real Smartlead and Hetzner integration code — including its
 * real batching, its real retry loop and its real payload construction. Only
 * the socket at the very bottom is a fake, and what it recorded is what the
 * assertions are made against.
 */

const ORG = 'org_test_1'

const INBOXES: SendableInbox[] = [
  { id: 'i1', email: 'cam@revcenterhq.com', domain: 'revcenterhq.com' },
  { id: 'i2', email: 'dana@mrtnstrt.co', domain: 'mrtnstrt.co' },
  { id: 'i3', email: 'eli@mortonsourcing.com', domain: 'mortonsourcing.com' },
]

/**
 * A mailbox on a domain whose registration lapsed. It still reads `active` in
 * the inbox table, exactly as the fifty-two real ones did for eleven days.
 */
const DEAD: UnsendableInbox[] = [
  {
    email: 'fay@trymortonai.com',
    domain: 'trymortonai.com',
    reason: 'domain fails SPF, DKIM and DMARC — check the registration',
  },
]

function makeStore(over: Partial<PublicApiStore> = {}): PublicApiStore {
  return {
    getSmartleadApiKey: async () => 'sl_test_key',
    getHetznerApiKey: async () => 'hz_test_key',
    listSendableInboxes: async () => INBOXES,
    listUnsendableInboxes: async () => DEAD,
    recordProvisionedServer: async () => ({ id: 'srv_local_1' }),
    ...over,
  }
}

const SMARTLEAD_ACCOUNTS = [
  { id: 901, from_email: 'cam@revcenterhq.com' },
  { id: 902, from_email: 'dana@mrtnstrt.co' },
  { id: 903, from_email: 'eli@mortonsourcing.com' },
  { id: 904, from_email: 'fay@trymortonai.com' },
]

function smartleadRoutes(overrides: Parameters<typeof createFakeHttp>[0] = []) {
  return [
    ...overrides,
    { match: 'GET /api/v1/email-accounts', body: SMARTLEAD_ACCOUNTS },
    { match: 'POST /api/v1/campaigns/create', body: { ok: true, id: 55501 } },
    { match: 'POST /api/v1/campaigns', body: { ok: true } },
    { match: 'PATCH /api/v1/campaigns', body: { ok: true } },
    {
      match: 'GET /api/v1/campaigns',
      body: { total_leads: 2, emails_sent: 0 },
    },
  ]
}

function makeDeps(
  http: FakeHttp,
  store: PublicApiStore = makeStore(),
): PublicApiDeps {
  return {
    store,
    hetznerFor: (key) => createHetznerClient(key, http.client),
    smartleadFor: (key) => createSmartleadClient(key, http.client),
    // Not exercised here; the registration surface has its own suite.
    registrationsFor: async () => {
      throw new Error('registrar not configured in this test')
    },
    clock: { now: () => new Date('2026-09-21T12:00:00Z') },
    log: { info: () => {}, warn: () => {}, error: () => {} },
  }
}

/** Boots the router on an ephemeral port and returns a `fetch`-style caller. */
async function serve(deps: PublicApiDeps) {
  const app = express()
  app.use(express.json())
  app.use(
    '/api/public',
    createPublicApiRouter(deps, (req, _res, next) => {
      ;(req as unknown as { organizationId: string }).organizationId = ORG
      next()
    }),
  )

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s))
  })
  const { port } = server.address() as AddressInfo

  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/public${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  return { call, close: () => new Promise((r) => server.close(() => r(null))) }
}

const SEQUENCES = [
  { subject: 'Quick question', email_body: '<p>Hi {{first_name}}</p>' },
  {
    subject: 'Following up',
    email_body: '<p>Circling back</p>',
    seq_delay_details: { delay_in_days: 3 },
  },
]

const LEADS = [
  { email: 'lead1@acme.com', first_name: 'Lee' },
  { email: 'lead2@acme.com', first_name: 'Sam' },
]

describe('public API — campaign launch', () => {
  let http: FakeHttp
  let api: Awaited<ReturnType<typeof serve>>

  beforeAll(async () => {
    http = createFakeHttp(smartleadRoutes())
    api = await serve(makeDeps(http))
  })
  afterAll(() => api.close())

  it('creates a campaign, attaches sequences, inboxes and leads', async () => {
    const res = await api.call('POST', '/campaigns', {
      name: 'Q4 outbound',
      sequences: SEQUENCES,
      leads: LEADS,
    })

    expect(res.status).toBe(201)
    expect(res.body.campaignId).toBe(55501)
    expect(res.body.leadCount).toBe(2)

    // The calls Smartlead actually received, in order.
    const created = http.callsTo('/api/v1/campaigns/create')
    expect(created).toHaveLength(1)
    expect(created[0].body).toEqual({ name: 'Q4 outbound' })
  })

  it('does not start the campaign unless asked', async () => {
    // `start` defaults to false — creating is reversible, sending is not.
    const statusCalls = http.calls.filter((c) => c.path.endsWith('/status'))
    expect(statusCalls).toHaveLength(0)
  })

  it('numbers sequence steps and carries the delay through', async () => {
    const seq = http.callsTo('/api/v1/campaigns/55501/sequences')
    expect(seq).toHaveLength(1)
    const payload = seq[0].body as Array<Record<string, unknown>>
    expect(payload.map((s) => s.seq_number)).toEqual([1, 2])
    expect(payload[0].seq_delay_details).toEqual({ delay_in_days: 0 })
    expect(payload[1].seq_delay_details).toEqual({ delay_in_days: 3 })
  })

  it('assigns email accounts one per request, as the API requires', async () => {
    const assigns = http.callsTo('/api/v1/campaigns/55501/email-accounts')
    expect(assigns).toHaveLength(3)
    expect(
      assigns.map(
        (c) => (c.body as { email_account_id: number }).email_account_id,
      ),
    ).toEqual([901, 902, 903])
  })

  it('never assigns the mailbox whose domain expired', async () => {
    // 904 is fay@trymortonai.com. Smartlead still lists the account, our own
    // inbox table still says active — the only thing that knows better is the
    // auth-check result, which is why the sendable set is derived from it.
    const assigns = http.callsTo('/api/v1/campaigns/55501/email-accounts')
    const ids = assigns.map(
      (c) => (c.body as { email_account_id: number }).email_account_id,
    )
    expect(ids).not.toContain(904)
  })

  it('reports what it skipped instead of silently dropping it', async () => {
    const res = await api.call('POST', '/campaigns', {
      name: 'Second run',
      sequences: SEQUENCES,
      leads: [],
    })
    expect(res.body.skippedInboxes).toContainEqual(
      expect.objectContaining({ email: 'fay@trymortonai.com' }),
    )
  })
})

describe('public API — lead batching', () => {
  it('splits leads into batches of 400', async () => {
    const http = createFakeHttp(smartleadRoutes())
    const api = await serve(makeDeps(http))

    const leads = Array.from({ length: 950 }, (_, i) => ({
      email: `lead${i}@acme.com`,
    }))

    const res = await api.call('POST', '/campaigns', {
      name: 'Bulk',
      sequences: SEQUENCES,
      leads,
    })
    expect(res.status).toBe(201)

    const batches = http.callsTo('/api/v1/campaigns/55501/leads')
    expect(batches).toHaveLength(3)
    const sizes = batches.map(
      (b) => (b.body as { lead_list: unknown[] }).lead_list.length,
    )
    expect(sizes).toEqual([400, 400, 150])

    await api.close()
  })
})

describe('public API — starting a campaign', () => {
  it('sends status ACTIVE only when start is true', async () => {
    const http = createFakeHttp(smartleadRoutes())
    const api = await serve(makeDeps(http))

    await api.call('POST', '/campaigns', {
      name: 'Go live',
      sequences: SEQUENCES,
      leads: LEADS,
      start: true,
    })

    const status = http.calls.filter((c) => c.path.endsWith('/status'))
    expect(status).toHaveLength(1)
    expect(status[0].method).toBe('PATCH')
    expect(status[0].body).toEqual({ status: 'ACTIVE' })

    await api.close()
  })

  it('maps pause and stop to the right status values', async () => {
    const http = createFakeHttp(smartleadRoutes())
    const api = await serve(makeDeps(http))

    await api.call('PATCH', '/campaigns/55501/status', { status: 'pause' })
    await api.call('PATCH', '/campaigns/55501/status', { status: 'stop' })

    const status = http.calls.filter((c) => c.path.endsWith('/status'))
    expect(status.map((c) => c.body)).toEqual([
      { status: 'PAUSED' },
      { status: 'STOPPED' },
    ])

    await api.close()
  })
})

describe('public API — refusals', () => {
  it('rejects a dead Smartlead key before creating anything', async () => {
    // Exactly today's production state: a stored key that Smartlead 401s.
    const http = createFakeHttp([
      {
        match: 'GET /api/v1/email-accounts',
        status: 401,
        body: { message: 'Invalid API Key' },
      },
    ])
    const api = await serve(makeDeps(http))

    const res = await api.call('POST', '/campaigns', {
      name: 'Doomed',
      sequences: SEQUENCES,
      leads: LEADS,
    })

    expect(res.status).toBe(502)
    expect(res.body.error.code).toBe('SMARTLEAD_KEY_INVALID')
    // Nothing half-built left behind in Smartlead.
    expect(http.callsTo('/api/v1/campaigns/create')).toHaveLength(0)

    await api.close()
  })

  it('refuses when every inbox is on an expired domain', async () => {
    const http = createFakeHttp(smartleadRoutes())
    const api = await serve(
      makeDeps(http, makeStore({ listSendableInboxes: async () => [] })),
    )

    const res = await api.call('POST', '/campaigns', {
      name: 'No senders',
      sequences: SEQUENCES,
      leads: LEADS,
    })

    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('NO_SENDABLE_INBOXES')

    await api.close()
  })

  it('rejects a campaign with no sequence steps', async () => {
    const http = createFakeHttp(smartleadRoutes())
    const api = await serve(makeDeps(http))

    const res = await api.call('POST', '/campaigns', {
      name: 'Empty',
      sequences: [],
      leads: [],
    })

    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('VALIDATION_ERROR')

    await api.close()
  })

  it('refuses to provision when no Hetzner key is configured', async () => {
    const http = createFakeHttp([])
    const api = await serve(
      makeDeps(http, makeStore({ getHetznerApiKey: async () => null })),
    )

    const res = await api.call('POST', '/servers', { name: 'mail-13' })

    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('PROVIDER_NOT_CONFIGURED')

    await api.close()
  })
})

describe('public API — server provisioning', () => {
  it('creates the server and records it', async () => {
    const http = createFakeHttp([
      {
        match: 'POST /v1/servers',
        body: {
          server: {
            id: 166400001,
            name: 'mail-13',
            status: 'initializing',
            public_net: { ipv4: { ip: '2.28.99.99' } },
          },
        },
      },
    ])
    const api = await serve(makeDeps(http))

    const res = await api.call('POST', '/servers', {
      name: 'mail-13',
      location: 'nbg1',
    })

    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({
      serverId: 'srv_local_1',
      providerServerId: 166400001,
      ipAddress: '2.28.99.99',
    })

    const created = http.callsTo('/v1/servers')
    expect(created).toHaveLength(1)
    expect(created[0].body).toMatchObject({
      name: 'mail-13',
      // cpx12 is the cheapest type this account can actually build.
      server_type: 'cpx12',
      location: 'nbg1',
      image: 'ubuntu-24.04',
    })
    expect(created[0].headers).toMatchObject({
      Authorization: 'Bearer hz_test_key',
    })

    await api.close()
  })
})

describe('dependency injection — the seam itself', () => {
  it('keeps one organization credentials out of another request', async () => {
    const http = createFakeHttp(smartleadRoutes())
    const seen: string[] = []

    const deps = makeDeps(
      http,
      makeStore({ getSmartleadApiKey: async () => 'sl_org_b_key' }),
    )
    const spied: PublicApiDeps = {
      ...deps,
      smartleadFor: (key) => {
        seen.push(key)
        return deps.smartleadFor(key)
      },
    }
    const api = await serve(spied)

    await api.call('POST', '/campaigns', {
      name: 'Scoped',
      sequences: SEQUENCES,
      leads: [],
    })

    // The client is built per request from that org's stored key, never reused.
    expect(seen).toEqual(['sl_org_b_key'])

    await api.close()
  })
})
