/**
 * The one seam every outbound HTTP integration goes through.
 *
 * Both `hetzner.integration.ts` and `smartlead.integration.ts` funnel every
 * call through a module-private `apiRequest` that reaches straight for global
 * `fetch`. That single line is why none of the provisioning or campaign code
 * can be tested: to exercise `createCampaign` you had to either hit Smartlead
 * for real or stub the global, and stubbing the global leaks across test files
 * in ways that fail only when the suite is run in a different order.
 *
 * Making the client a parameter — defaulted to real `fetch`, so no existing
 * caller changes — turns both integrations into something a test can drive with
 * a plain function. That is the whole of the dependency injection here: no
 * container, no decorators, no registration. A function that takes its
 * collaborator as an argument is already injectable.
 */

export type HttpClient = (url: string, init?: RequestInit) => Promise<Response>

/** Real network access. The default everywhere outside tests. */
export const defaultHttpClient: HttpClient = (url, init) => fetch(url, init)

/**
 * A recording fake for tests.
 *
 * Routes are matched in insertion order by `METHOD /path` prefix, so a test
 * declares only the calls it cares about and any unmatched request throws
 * naming the path — a missing stub reads as "you forgot to stub POST
 * /campaigns/create", not as a null dereference three frames deeper.
 *
 * Every request is recorded, because for these integrations the request is
 * usually the thing under test: whether leads were batched at 400, whether
 * email accounts were assigned one per call, whether the status PATCH carried
 * `ACTIVE`. Assertions are made against `calls`.
 */
export interface RecordedCall {
  method: string
  url: string
  path: string
  body: unknown
  headers: Record<string, string>
}

export interface FakeRoute {
  /** e.g. 'POST /campaigns/create', or 'GET /email-accounts' for a prefix match. */
  match: string
  status?: number
  /** Body to return. A function receives the recorded call. */
  body?: unknown | ((call: RecordedCall) => unknown)
}

export interface FakeHttp {
  client: HttpClient
  calls: RecordedCall[]
  /** Calls whose path starts with the given string, in order. */
  callsTo: (pathPrefix: string) => RecordedCall[]
}

export function createFakeHttp(routes: FakeRoute[]): FakeHttp {
  const calls: RecordedCall[] = []

  const client: HttpClient = async (url, init = {}) => {
    const method = (init.method ?? 'GET').toUpperCase()
    const parsed = new URL(url)
    // The API key rides as a query param on Smartlead; drop the query so route
    // matching stays readable and secrets never land in an assertion message.
    const path = parsed.pathname

    let body: unknown
    if (typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    }

    const call: RecordedCall = {
      method,
      url,
      path,
      body,
      headers: (init.headers ?? {}) as Record<string, string>,
    }
    calls.push(call)

    const route = routes.find((r) => {
      const [routeMethod, routePath] = r.match.split(' ')
      return routeMethod === method && path.startsWith(routePath)
    })

    if (!route) {
      throw new Error(
        `FakeHttp: no route stubbed for "${method} ${path}". ` +
          `Stubbed: ${routes.map((r) => r.match).join(', ') || '(none)'}`,
      )
    }

    const payload =
      typeof route.body === 'function'
        ? (route.body as (c: RecordedCall) => unknown)(call)
        : route.body

    const status = route.status ?? 200

    return new Response(
      payload === undefined ? '{}' : JSON.stringify(payload),
      {
        status,
        headers: { 'Content-Type': 'application/json' },
      },
    )
  }

  return {
    client,
    calls,
    callsTo: (pathPrefix) => calls.filter((c) => c.path.startsWith(pathPrefix)),
  }
}
