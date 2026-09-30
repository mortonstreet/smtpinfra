import { z } from 'zod'

const envSchema = z.object({
  API_URL: z.url().default('http://localhost:8000/api'),
  APP_URL: z.string().default('http://localhost:3000'),
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  // Pusher
  PUSHER_ENABLED: z
    .string()
    .default('false')
    .transform((val) => val === 'true'),
  PUSHER_KEY: z.string().default('app-key'),
  PUSHER_HOST: z.string().default('localhost'),
  PUSHER_PORT: z.coerce.number().default(6001),
  PUSHER_USE_TLS: z
    .string()
    .default('false')
    .transform((val) => val === 'true'),
  // PostHog
  POSTHOG_ENABLED: z
    .string()
    .default('false')
    .transform((val) => val === 'true'),
  POSTHOG_KEY: z.string().default(''),
  POSTHOG_PROJECT_TOKEN: z.string().default(''),
  POSTHOG_HOST: z.string().default('https://us.i.posthog.com'),
  SENTRY_DSN: z.string().default(''),
  LOGO_DEV_TOKEN: z.string().default(''),
})

export const env = envSchema.parse({
  API_URL: process.env.NEXT_PUBLIC_API_URL,
  APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NODE_ENV: process.env.NODE_ENV,
  PUSHER_ENABLED: process.env.NEXT_PUBLIC_PUSHER_ENABLED,
  PUSHER_KEY: process.env.NEXT_PUBLIC_PUSHER_KEY,
  PUSHER_HOST: process.env.NEXT_PUBLIC_PUSHER_HOST,
  PUSHER_PORT: process.env.NEXT_PUBLIC_PUSHER_PORT,
  PUSHER_USE_TLS: process.env.NEXT_PUBLIC_PUSHER_USE_TLS,
  POSTHOG_ENABLED: process.env.NEXT_PUBLIC_POSTHOG_ENABLED,
  POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY,
  POSTHOG_PROJECT_TOKEN: process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN,
  POSTHOG_HOST: process.env.NEXT_PUBLIC_POSTHOG_HOST,
  SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
  LOGO_DEV_TOKEN: process.env.NEXT_PUBLIC_LOGO_DEV_TOKEN,
})

export const ENDPOINTS = {
  USER: {
    ACCOUNT: '/user/account',
  },
  AUTH: {
    VERIFY_EMAIL: '/auth/verify-email',
    RESET_PASSWORD: '/auth/reset-password',
    FORGOT_PASSWORD: '/auth/request-password-reset',
    SIGN_IN: '/auth/sign-in',
    SIGN_UP: '/auth/sign-up',
    SIGN_OUT: '/auth/sign-out',
    CHANGE_PASSWORD: '/auth/change-password',
  },
  ORGANIZATION: {
    INVITE_MEMBER: '/auth/organization/invite-member',
    CREDIT_BALANCE: (orgId: string) => `/organization/${orgId}/credit-balance`,
  },
  WORKSPACES: {
    SETTINGS: (orgId: string) => `/workspaces/${orgId}/settings`,
    CLIENTS: {
      LIST: (orgId: string, options?: { search?: string; limit?: number }) => {
        const params = new URLSearchParams()
        if (options?.search) params.set('search', options.search)
        if (options?.limit) params.set('limit', String(options.limit))
        const query = params.toString()
        return `/workspaces/${orgId}/clients${query ? `?${query}` : ''}`
      },
      CREATE: (orgId: string) => `/workspaces/${orgId}/clients`,
      UPDATE: (orgId: string, clientId: string) =>
        `/workspaces/${orgId}/clients/${clientId}`,
      DELETE: (orgId: string, clientId: string) =>
        `/workspaces/${orgId}/clients/${clientId}`,
      VERIFY_SMARTLEAD: (orgId: string, clientId: string) =>
        `/workspaces/${orgId}/clients/${clientId}/smartlead/verify`,
    },
    INTEGRATIONS: {
      LIST: (orgId: string) => `/workspaces/${orgId}/integrations`,
      CREATE: (orgId: string) => `/workspaces/${orgId}/integrations`,
      UPDATE: (orgId: string, provider: string) =>
        `/workspaces/${orgId}/integrations/${provider}`,
      DELETE: (orgId: string, provider: string) =>
        `/workspaces/${orgId}/integrations/${provider}`,
      VERIFY: (orgId: string, provider: string) =>
        `/workspaces/${orgId}/integrations/${provider}/verify`,
    },
    API_KEYS: {
      LIST: (orgId: string) => `/workspaces/${orgId}/api-keys`,
      CREATE: (orgId: string) => `/workspaces/${orgId}/api-keys`,
      DELETE: (orgId: string, keyId: string) =>
        `/workspaces/${orgId}/api-keys/${keyId}`,
    },
  },
  ADMIN: {
    STATS: '/admin/stats',
    USERS: '/admin/users',
    ORGANIZATIONS: '/admin/organizations',
    ADD_CREDITS: (organizationId: string) =>
      `/admin/organizations/${organizationId}/credits`,
  },
  NOTIFICATIONS: {
    LIST: '/notifications',
    UNREAD_COUNT: '/notifications/unread-count',
    MARK_READ: '/notifications/mark-read',
    MARK_ALL_READ: '/notifications/mark-all-read',
  },
  REPUTATION: {
    OVERVIEW: (orgId: string) => `/reputation/${orgId}/overview`,
    INFRASTRUCTURE_ALERTS: (orgId: string) =>
      `/reputation/${orgId}/infrastructure-alerts`,
    DELIVERABILITY_AUDIT: (orgId: string) =>
      `/reputation/${orgId}/deliverability-audit`,
    DOMAIN_AUDIT: (orgId: string) => `/reputation/${orgId}/domain-audit`,
    DELIVERABILITY_TIMESERIES: (orgId: string, days = 45) =>
      `/reputation/${orgId}/deliverability-timeseries?days=${days}`,
    BOUNCE_ATTRIBUTION: (orgId: string, receiver?: string, hours = 168) =>
      `/reputation/${orgId}/bounce-attribution?hours=${hours}${receiver ? `&receiver=${encodeURIComponent(receiver)}` : ''}`,
    IPS: {
      LIST: (orgId: string) => `/reputation/${orgId}/ips`,
      GET: (orgId: string, ipId: string) => `/reputation/${orgId}/ips/${ipId}`,
      HISTORY: (orgId: string, ipId: string) =>
        `/reputation/${orgId}/ips/${ipId}/history`,
      CHECK: (orgId: string, ipId: string) =>
        `/reputation/${orgId}/ips/${ipId}/check`,
    },
    DOMAINS: {
      LIST: (orgId: string) => `/reputation/${orgId}/domains`,
      GET: (orgId: string, domainId: string) =>
        `/reputation/${orgId}/domains/${domainId}`,
      HISTORY: (orgId: string, domainId: string) =>
        `/reputation/${orgId}/domains/${domainId}/history`,
      CHECK: (orgId: string, domainId: string) =>
        `/reputation/${orgId}/domains/${domainId}/check`,
    },
    WARMUP: {
      LIST: (orgId: string) => `/reputation/${orgId}/warmup`,
      GET: (orgId: string, inboxId: string) =>
        `/reputation/${orgId}/warmup/${inboxId}`,
      HISTORY: (orgId: string, inboxId: string) =>
        `/reputation/${orgId}/warmup/${inboxId}/history`,
    },
    DELIVERABILITY: {
      LIST: (orgId: string) => `/reputation/${orgId}/deliverability`,
      PROVIDER: (orgId: string, provider: string) =>
        `/reputation/${orgId}/deliverability/${provider}`,
    },
    ALERTS: {
      LIST: (orgId: string) => `/reputation/${orgId}/alerts`,
      ACKNOWLEDGE: (orgId: string, alertId: string) =>
        `/reputation/${orgId}/alerts/${alertId}/acknowledge`,
      DISMISS: (orgId: string, alertId: string) =>
        `/reputation/${orgId}/alerts/${alertId}`,
    },
    INFRA: {
      STATUS: (orgId: string) => `/reputation/${orgId}/infra/status`,
      TARGET_STATUS: (orgId: string, target: string) =>
        `/reputation/${orgId}/infra/status/${encodeURIComponent(target)}`,
      EVENTS: (orgId: string) => `/reputation/${orgId}/infra/events`,
      TARGETS: (orgId: string) => `/reputation/${orgId}/infra/targets`,
      DISCOVER: (orgId: string) => `/reputation/${orgId}/infra/discover`,
      CHECK: (orgId: string) => `/reputation/${orgId}/infra/check`,
      CHECK_INFRASTRUCTURE: (orgId: string) =>
        `/reputation/${orgId}/infra/check/infrastructure`,
      DELIST: (orgId: string, target: string, rbl: string) =>
        `/reputation/${orgId}/infra/delist/${encodeURIComponent(target)}/${encodeURIComponent(rbl)}`,
    },
  },
  DASHBOARD: {
    OVERVIEW: (orgId: string) => `/dashboard/${orgId}/overview`,
    TIMELINE: (orgId: string) => `/dashboard/${orgId}/timeline`,
    CAMPAIGNS: (orgId: string) => `/dashboard/${orgId}/campaigns`,
    INFRASTRUCTURE: (orgId: string) => `/dashboard/${orgId}/infrastructure`,
    EXPORT: (orgId: string) => `/dashboard/${orgId}/export`,
  },
  LOGS: {
    LIST: (orgId: string) => `/logs?organizationId=${orgId}`,
    GET: (orgId: string, logId: string) =>
      `/logs/${logId}?organizationId=${orgId}`,
    STATS: (orgId: string) => `/logs/stats?organizationId=${orgId}`,
    EXPORT: (orgId: string) => `/logs/export?organizationId=${orgId}`,
    CLEANUP: (orgId: string) => `/logs/cleanup?organizationId=${orgId}`,
    EMAIL: {
      LIST: (orgId: string) => `/logs/email?organizationId=${orgId}`,
      GET: (orgId: string, logId: string) =>
        `/logs/email/${logId}?organizationId=${orgId}`,
    },
    SERVER: {
      LIST: (orgId: string) => `/logs/server?organizationId=${orgId}`,
      GET: (orgId: string, logId: string) =>
        `/logs/server/${logId}?organizationId=${orgId}`,
    },
    BOUNCES: {
      LIST: (orgId: string) => `/logs/bounces?organizationId=${orgId}`,
      GET: (orgId: string, logId: string) =>
        `/logs/bounces/${logId}?organizationId=${orgId}`,
    },
  },
  UNIBOX: {
    THREADS: {
      LIST: (orgId: string) => `/unibox/threads?organizationId=${orgId}`,
      GET: (orgId: string, threadId: string) =>
        `/unibox/threads/${threadId}?organizationId=${orgId}`,
      UPDATE: (orgId: string, threadId: string) =>
        `/unibox/threads/${threadId}?organizationId=${orgId}`,
    },
    EMAILS: {
      LIST: (orgId: string) => `/unibox/emails?organizationId=${orgId}`,
      GET: (orgId: string, emailId: string) =>
        `/unibox/emails/${emailId}?organizationId=${orgId}`,
      UPDATE: (orgId: string, emailId: string) =>
        `/unibox/emails/${emailId}?organizationId=${orgId}`,
      BULK: (orgId: string) => `/unibox/emails/bulk?organizationId=${orgId}`,
    },
    REPLY: (orgId: string) => `/unibox/reply?organizationId=${orgId}`,
    DRAFTS: {
      LIST: (orgId: string) => `/unibox/drafts?organizationId=${orgId}`,
      CREATE: (orgId: string) => `/unibox/drafts?organizationId=${orgId}`,
      UPDATE: (orgId: string, draftId: string) =>
        `/unibox/drafts/${draftId}?organizationId=${orgId}`,
      DELETE: (orgId: string, draftId: string) =>
        `/unibox/drafts/${draftId}?organizationId=${orgId}`,
    },
    STATS: (orgId: string) => `/unibox/stats?organizationId=${orgId}`,
    SEARCH: (orgId: string) => `/unibox/search?organizationId=${orgId}`,
  },
  LISTS: {
    LIST: () => '/lists',
    GET: (listId: string) => `/lists/${listId}`,
    STATS: (listId: string) => `/lists/${listId}/stats`,
    CREATE: () => '/lists',
    UPDATE: (listId: string) => `/lists/${listId}`,
    DELETE: (listId: string) => `/lists/${listId}`,
    SEARCH: () => '/lists/search',
    TAGS: () => '/lists/tags',
    LEADS: (listId: string) => `/lists/${listId}/leads`,
    EXPORT: (listId: string) => `/lists/${listId}/export`,
    IMPORT: {
      UPLOAD: (listId: string) => `/lists/${listId}/import/upload`,
      PREVIEW: (listId: string) => `/lists/${listId}/import/preview`,
      EXECUTE: (listId: string) => `/lists/${listId}/import/execute`,
      STATUS: (listId: string, importId: string) =>
        `/lists/${listId}/import/${importId}`,
      CANCEL: (listId: string, importId: string) =>
        `/lists/${listId}/import/${importId}`,
    },
  },
  LEADS: {
    LIST: () => '/leads',
    GET: (leadId: string) => `/leads/${leadId}`,
    ACTIVITY: (leadId: string) => `/leads/${leadId}/activity`,
    CREATE: () => '/leads',
    UPDATE: (leadId: string) => `/leads/${leadId}`,
    DELETE: (leadId: string) => `/leads/${leadId}`,
    BULK: () => '/leads/bulk',
    SEARCH: () => '/leads/search',
    ADD_TAGS: (leadId: string) => `/leads/${leadId}/tags`,
    REMOVE_TAGS: (leadId: string) => `/leads/${leadId}/tags`,
    BLOCK: (leadId: string) => `/leads/${leadId}/block`,
    UNSUBSCRIBE: (leadId: string) => `/leads/${leadId}/unsubscribe`,
  },
  BLOCKLIST: {
    LIST: () => '/blocklist',
    CREATE: () => '/blocklist',
    BULK: () => '/blocklist/bulk',
    DELETE: (id: string) => `/blocklist/${id}`,
  },
  UNSUBSCRIBES: {
    LIST: () => '/unsubscribes',
    CREATE: () => '/unsubscribes',
    DELETE: (id: string) => `/unsubscribes/${id}`,
  },
  SERVERS: {
    LIST: (
      orgId: string,
      options?: string | { clientId?: string; search?: string; limit?: number },
    ) => {
      const params = new URLSearchParams()
      const clientId = typeof options === 'string' ? options : options?.clientId
      if (clientId) params.set('clientId', clientId)
      if (typeof options !== 'string' && options?.search)
        params.set('search', options.search)
      if (typeof options !== 'string' && options?.limit)
        params.set('limit', String(options.limit))
      const query = params.toString()
      return `/infrastructure/${orgId}/servers${query ? `?${query}` : ''}`
    },
    GET: (orgId: string, serverId: string) =>
      `/infrastructure/${orgId}/servers/${serverId}`,
    CREATE: (orgId: string) => `/infrastructure/${orgId}/servers`,
    UPDATE: (orgId: string, serverId: string) =>
      `/infrastructure/${orgId}/servers/${serverId}`,
    DELETE: (orgId: string, serverId: string) =>
      `/infrastructure/${orgId}/servers/${serverId}`,
    TEST: (orgId: string, serverId: string) =>
      `/infrastructure/${orgId}/servers/${serverId}/test`,
    TEST_PROVISIONING: (orgId: string, serverId: string) =>
      `/infrastructure/${orgId}/servers/${serverId}/provisioning-test`,
    MAIL_HEALTH: (orgId: string, serverId: string) =>
      `/infrastructure/${orgId}/servers/${serverId}/mail-health`,
    BOOTSTRAP: (orgId: string, serverId: string) =>
      `/infrastructure/${orgId}/servers/${serverId}/bootstrap`,
  },
  INFRASTRUCTURE: {
    PROVIDERS: {
      LIST: (orgId: string) => `/infrastructure/${orgId}/providers`,
      UPSERT: (orgId: string) => `/infrastructure/${orgId}/providers`,
      VERIFY: (orgId: string, providerId: string) =>
        `/infrastructure/${orgId}/providers/${providerId}/verify`,
    },
    PORKBUN_DOMAINS: (
      orgId: string,
      options?: { search?: string; limit?: number },
    ) => {
      const params = new URLSearchParams()
      if (options?.search) params.set('search', options.search)
      if (options?.limit) params.set('limit', String(options.limit))
      const query = params.toString()
      return `/infrastructure/${orgId}/porkbun/domains${query ? `?${query}` : ''}`
    },
    DOMAIN_REGISTRATIONS: (
      orgId: string,
      options?: {
        riskLevels?: string[]
        registrar?: string
        inScope?: boolean
      },
    ) => {
      const params = new URLSearchParams()
      if (options?.riskLevels?.length)
        params.set('riskLevels', options.riskLevels.join(','))
      if (options?.registrar) params.set('registrar', options.registrar)
      if (options?.inScope !== undefined)
        params.set('inScope', String(options.inScope))
      const query = params.toString()
      return `/infrastructure/${orgId}/domain-registrations${query ? `?${query}` : ''}`
    },
    DOMAIN_REGISTRATION_SUMMARY: (orgId: string) =>
      `/infrastructure/${orgId}/domain-registrations/summary`,
    SYNC_DOMAIN_REGISTRATIONS: (orgId: string) =>
      `/infrastructure/${orgId}/domain-registrations/sync`,
    PROVISION_HETZNER_MAIL_SERVER: (orgId: string) =>
      `/infrastructure/${orgId}/provision/hetzner-mail-server`,
    DEPROVISION_HETZNER_MAIL_SERVER: (orgId: string) =>
      `/infrastructure/${orgId}/deprovision/hetzner-mail-server`,
    PROVISION_MAIL_SERVER: (orgId: string) =>
      `/infrastructure/${orgId}/provision/mail-server`,
    DEPROVISION_MAIL_SERVER: (orgId: string) =>
      `/infrastructure/${orgId}/deprovision/mail-server`,
    PROVISIONING_JOBS: (
      orgId: string,
      options?: {
        clientId?: string
        serverId?: string
        status?: string
        limit?: number
      },
    ) => {
      const params = new URLSearchParams()
      if (options?.clientId) params.set('clientId', options.clientId)
      if (options?.serverId) params.set('serverId', options.serverId)
      if (options?.status) params.set('status', options.status)
      if (options?.limit) params.set('limit', String(options.limit))
      const query = params.toString()
      return `/infrastructure/${orgId}/provisioning-jobs${query ? `?${query}` : ''}`
    },
    PROVISIONING_JOB: (orgId: string, jobId: string) =>
      `/infrastructure/${orgId}/provisioning-jobs/${jobId}`,
  },
  DOMAINS: {
    LIST: (
      orgId: string,
      serverId?: string,
      clientId?: string,
      options?: { search?: string; limit?: number },
    ) => {
      const params = new URLSearchParams()
      if (serverId) params.set('serverId', serverId)
      if (clientId) params.set('clientId', clientId)
      if (options?.search) params.set('search', options.search)
      if (options?.limit) params.set('limit', String(options.limit))
      const query = params.toString()
      return `/infrastructure/${orgId}/domains${query ? `?${query}` : ''}`
    },
    GET: (orgId: string, domainId: string) =>
      `/infrastructure/${orgId}/domains/${domainId}`,
    CREATE: (orgId: string) => `/infrastructure/${orgId}/domains`,
    IMPORT: (orgId: string) => `/infrastructure/${orgId}/domains/import`,
    BULK: (orgId: string) => `/infrastructure/${orgId}/domains/bulk`,
    UPDATE: (orgId: string, domainId: string) =>
      `/infrastructure/${orgId}/domains/${domainId}`,
    DELETE: (orgId: string, domainId: string) =>
      `/infrastructure/${orgId}/domains/${domainId}`,
    PROVISION: (orgId: string, domainId: string) =>
      `/infrastructure/${orgId}/domains/${domainId}/provision`,
    VERIFY: (orgId: string, domainId: string) =>
      `/infrastructure/${orgId}/domains/${domainId}/verify`,
  },
  INBOXES: {
    LIST: (
      orgId: string,
      serverId?: string,
      domainId?: string,
      clientId?: string,
      options?: { search?: string; limit?: number },
    ) => {
      const params = new URLSearchParams()
      if (serverId) params.set('serverId', serverId)
      if (domainId) params.set('domainId', domainId)
      if (clientId) params.set('clientId', clientId)
      if (options?.search) params.set('search', options.search)
      if (options?.limit) params.set('limit', String(options.limit))
      const query = params.toString()
      return `/infrastructure/${orgId}/inboxes${query ? `?${query}` : ''}`
    },
    GET: (orgId: string, inboxId: string) =>
      `/infrastructure/${orgId}/inboxes/${inboxId}`,
    CREATE: (orgId: string) => `/infrastructure/${orgId}/inboxes`,
    UPDATE: (orgId: string, inboxId: string) =>
      `/infrastructure/${orgId}/inboxes/${inboxId}`,
    DELETE: (orgId: string, inboxId: string) =>
      `/infrastructure/${orgId}/inboxes/${inboxId}`,
    WARMUP: {
      CONFIG: (orgId: string, inboxId: string) =>
        `/infrastructure/${orgId}/inboxes/${inboxId}/warmup`,
      TOGGLE: (orgId: string, inboxId: string) =>
        `/infrastructure/${orgId}/inboxes/${inboxId}/warmup/toggle`,
      STATS: (orgId: string, inboxId: string) =>
        `/infrastructure/${orgId}/inboxes/${inboxId}/warmup-stats`,
    },
    DAILY_STATS: (orgId: string, inboxId: string) =>
      `/infrastructure/${orgId}/inboxes/${inboxId}/daily-stats`,
    ISSUES: (orgId: string, inboxId: string) =>
      `/infrastructure/${orgId}/inboxes/${inboxId}/issues`,
    BULK: (orgId: string) => `/infrastructure/${orgId}/inboxes/bulk`,
    IMPORT: (orgId: string) => `/infrastructure/${orgId}/inboxes/import`,
    IMPORT_JOB: (orgId: string) =>
      `/infrastructure/${orgId}/inboxes/import-jobs`,
    IMPORT_JOB_STATUS: (orgId: string, jobId: string) =>
      `/infrastructure/${orgId}/inboxes/import-jobs/${jobId}`,
    BULK_REGISTER_SMARTLEAD: (orgId: string) =>
      `/infrastructure/${orgId}/inboxes/smartlead/register`,
    EXPORT_SMARTLEAD_CSV: (orgId: string) =>
      `/infrastructure/${orgId}/inboxes/smartlead/export`,
    TEST: (orgId: string, inboxId: string) =>
      `/infrastructure/${orgId}/inboxes/${inboxId}/test`,
    SEND: (orgId: string, inboxId: string) =>
      `/infrastructure/${orgId}/inboxes/${inboxId}/send`,
  },
  MAILBOXES: {
    LIST: (orgId: string, clientId?: string) =>
      `/infrastructure/${orgId}/mailboxes${clientId ? `?clientId=${clientId}` : ''}`,
    STATS: (orgId: string, clientId?: string) =>
      `/infrastructure/${orgId}/mailboxes/stats${clientId ? `?clientId=${clientId}` : ''}`,
    REFRESH_SMARTLEAD: (orgId: string) =>
      `/infrastructure/${orgId}/mailboxes/smartlead/refresh`,
  },
  CAMPAIGNS: {
    LIST: () => '/campaigns',
    GET: (campaignId: string) => `/campaigns/${campaignId}`,
    CREATE: () => '/campaigns',
    UPDATE: (campaignId: string) => `/campaigns/${campaignId}`,
    DELETE: (campaignId: string) => `/campaigns/${campaignId}`,
    DUPLICATE: (campaignId: string) => `/campaigns/${campaignId}/duplicate`,
    START: (campaignId: string) => `/campaigns/${campaignId}/start`,
    PAUSE: (campaignId: string) => `/campaigns/${campaignId}/pause`,
    RESUME: (campaignId: string) => `/campaigns/${campaignId}/resume`,
    STOP: (campaignId: string) => `/campaigns/${campaignId}/stop`,
    VALIDATION: (campaignId: string) => `/campaigns/${campaignId}/validation`,
    IMPORT_LEADS: (campaignId: string) =>
      `/campaigns/${campaignId}/leads/import`,
    SEQUENCES: {
      LIST: (campaignId: string) => `/campaigns/${campaignId}/sequences`,
      SAVE: (campaignId: string) => `/campaigns/${campaignId}/sequences`,
      DELETE: (campaignId: string, sequenceId: string) =>
        `/campaigns/${campaignId}/sequences/${sequenceId}`,
    },
    INBOXES: {
      LIST: (campaignId: string) => `/campaigns/${campaignId}/inboxes`,
      ASSIGN: (campaignId: string) => `/campaigns/${campaignId}/inboxes`,
      REMOVE: (campaignId: string, inboxId: string) =>
        `/campaigns/${campaignId}/inboxes/${inboxId}`,
    },
    SCHEDULE: (campaignId: string) => `/campaigns/${campaignId}/schedule`,
    SETTINGS: (campaignId: string) => `/campaigns/${campaignId}/settings`,
    LIST_ASSIGN: (campaignId: string) => `/campaigns/${campaignId}/list`,
    LEADS: {
      LIST: (campaignId: string) => `/campaigns/${campaignId}/leads`,
      PAUSE: (campaignId: string, leadId: string) =>
        `/campaigns/${campaignId}/leads/${leadId}/pause`,
      RESUME: (campaignId: string, leadId: string) =>
        `/campaigns/${campaignId}/leads/${leadId}/resume`,
    },
    STATS: {
      OVERVIEW: (campaignId: string) => `/campaigns/${campaignId}/stats`,
      SEQUENCES: (campaignId: string) =>
        `/campaigns/${campaignId}/stats/sequences`,
      VARIANTS: (campaignId: string) =>
        `/campaigns/${campaignId}/stats/variants`,
      TIMELINE: (campaignId: string) =>
        `/campaigns/${campaignId}/stats/timeline`,
    },
    SPINTAX: {
      PREVIEW: () => '/campaigns/spintax/preview',
      VALIDATE: () => '/campaigns/spintax/validate',
    },
  },
}

export const QUERY_KEYS = {
  organizations: () => ['organizations'] as const,
  infrastructureAlerts: (orgId?: string) =>
    ['reputation', 'infrastructure-alerts', orgId] as const,
  deliverabilityAudit: (orgId?: string) =>
    ['reputation', 'deliverability-audit', orgId] as const,
  deliverabilityTimeseries: (orgId?: string, days?: number) =>
    ['reputation', 'deliverability-timeseries', orgId, days] as const,
  bounceAttribution: (
    orgId?: string,
    receiver?: string | null,
    hours?: number,
  ) => ['reputation', 'bounce-attribution', orgId, receiver, hours] as const,
  userAccount: () => ['user', 'account'] as const,
  organizationMembers: (orgId?: string) =>
    ['organization', 'members', orgId] as const,
  organizationInvitations: (orgId?: string) =>
    ['organization', 'invitations', orgId] as const,
  organizationCreditBalance: (orgId?: string) =>
    ['organization', 'credit-balance', orgId] as const,
  workspaceSettings: (orgId?: string) =>
    ['workspace', 'settings', orgId] as const,
  workspaceClients: (orgId?: string, filters?: Record<string, unknown>) =>
    filters
      ? (['workspace', 'clients', orgId, filters] as const)
      : (['workspace', 'clients', orgId] as const),
  workspaceIntegrations: (orgId?: string) =>
    ['workspace', 'integrations', orgId] as const,
  workspaceApiKeys: (orgId?: string) =>
    ['workspace', 'api-keys', orgId] as const,
  adminStats: () => ['admin', 'stats'] as const,
  adminUsers: () => ['admin', 'users'] as const,
  adminOrganizations: () => ['admin', 'organizations'] as const,
  adminAddCredits: (organizationId?: string) =>
    ['admin', 'organizations', organizationId, 'credits'] as const,
  notifications: () => ['notifications'] as const,
  notificationsUnreadCount: () => ['notifications', 'unread-count'] as const,
  reputationOverview: (orgId?: string) =>
    ['reputation', 'overview', orgId] as const,
  reputationIps: (orgId?: string) => ['reputation', 'ips', orgId] as const,
  reputationIp: (orgId?: string, ipId?: string) =>
    ['reputation', 'ip', orgId, ipId] as const,
  reputationIpHistory: (orgId?: string, ipId?: string) =>
    ['reputation', 'ip', 'history', orgId, ipId] as const,
  reputationDomains: (orgId?: string) =>
    ['reputation', 'domains', orgId] as const,
  reputationDomain: (orgId?: string, domainId?: string) =>
    ['reputation', 'domain', orgId, domainId] as const,
  reputationDomainHistory: (orgId?: string, domainId?: string) =>
    ['reputation', 'domain', 'history', orgId, domainId] as const,
  reputationWarmup: (orgId?: string) =>
    ['reputation', 'warmup', orgId] as const,
  reputationWarmupInbox: (orgId?: string, inboxId?: string) =>
    ['reputation', 'warmup', 'inbox', orgId, inboxId] as const,
  reputationWarmupHistory: (orgId?: string, inboxId?: string) =>
    ['reputation', 'warmup', 'history', orgId, inboxId] as const,
  reputationDeliverability: (orgId?: string) =>
    ['reputation', 'deliverability', orgId] as const,
  reputationDeliverabilityProvider: (orgId?: string, provider?: string) =>
    ['reputation', 'deliverability', orgId, provider] as const,
  reputationAlerts: (orgId?: string) =>
    ['reputation', 'alerts', orgId] as const,
  rblStatus: (orgId?: string) =>
    ['reputation', 'rbl', 'status', orgId] as const,
  rblTargetStatus: (orgId?: string, target?: string) =>
    target
      ? (['reputation', 'rbl', 'target-status', orgId, target] as const)
      : (['reputation', 'rbl', 'target-status', orgId] as const),
  rblEvents: (
    orgId?: string,
    filters?: { limit?: number; event_type?: string },
  ) =>
    filters
      ? (['reputation', 'rbl', 'events', orgId, filters] as const)
      : (['reputation', 'rbl', 'events', orgId] as const),
  rblTargets: (orgId?: string) =>
    ['reputation', 'rbl', 'targets', orgId] as const,
  dashboardOverview: (orgId?: string, start?: string, end?: string) =>
    ['dashboard', 'overview', orgId, start, end] as const,
  dashboardTimeline: (
    orgId?: string,
    start?: string,
    end?: string,
    granularity?: string,
  ) => ['dashboard', 'timeline', orgId, start, end, granularity] as const,
  dashboardCampaigns: (
    orgId?: string,
    start?: string,
    end?: string,
    page?: number,
  ) => ['dashboard', 'campaigns', orgId, start, end, page] as const,
  dashboardInfrastructure: (orgId?: string) =>
    ['dashboard', 'infrastructure', orgId] as const,
  // Logs
  logs: (orgId?: string, filters?: Record<string, unknown>) =>
    ['logs', orgId, filters] as const,
  logsStats: (orgId?: string) => ['logs', 'stats', orgId] as const,
  log: (orgId?: string, logId?: string) =>
    ['logs', 'detail', orgId, logId] as const,
  emailSendLogs: (orgId?: string, filters?: Record<string, unknown>) =>
    ['logs', 'email', orgId, filters] as const,
  emailSendLog: (orgId?: string, logId?: string) =>
    ['logs', 'email', 'detail', orgId, logId] as const,
  serverConnectionLogs: (orgId?: string, filters?: Record<string, unknown>) =>
    ['logs', 'server', orgId, filters] as const,
  serverConnectionLog: (orgId?: string, logId?: string) =>
    ['logs', 'server', 'detail', orgId, logId] as const,
  bounceLogs: (orgId?: string, filters?: Record<string, unknown>) =>
    ['logs', 'bounces', orgId, filters] as const,
  bounceLog: (orgId?: string, logId?: string) =>
    ['logs', 'bounces', 'detail', orgId, logId] as const,
  // UniBox
  uniboxThreads: (orgId?: string, filters?: Record<string, unknown>) =>
    filters
      ? (['unibox', 'threads', orgId, filters] as const)
      : (['unibox', 'threads', orgId] as const),
  uniboxThread: (orgId?: string, threadId?: string) =>
    ['unibox', 'thread', orgId, threadId] as const,
  uniboxEmails: (orgId?: string, filters?: Record<string, unknown>) =>
    filters
      ? (['unibox', 'emails', orgId, filters] as const)
      : (['unibox', 'emails', orgId] as const),
  uniboxEmail: (orgId?: string, emailId?: string) =>
    ['unibox', 'email', orgId, emailId] as const,
  uniboxDrafts: (orgId?: string, threadId?: string) =>
    ['unibox', 'drafts', orgId, threadId] as const,
  uniboxStats: (orgId?: string) => ['unibox', 'stats', orgId] as const,
  uniboxSearch: (orgId?: string, query?: string) =>
    ['unibox', 'search', orgId, query] as const,
  // Lists
  lists: (filters?: Record<string, unknown>) => ['lists', filters] as const,
  list: (listId?: string) => ['lists', 'detail', listId] as const,
  listStats: (listId?: string) => ['lists', 'stats', listId] as const,
  listTags: () => ['lists', 'tags'] as const,
  // Leads
  leads: (filters?: Record<string, unknown>) => ['leads', filters] as const,
  lead: (leadId?: string) => ['leads', 'detail', leadId] as const,
  leadActivity: (leadId?: string) => ['leads', 'activity', leadId] as const,
  // Block list
  blocklist: (filters?: Record<string, unknown>) =>
    ['blocklist', filters] as const,
  // Unsubscribes
  unsubscribes: (filters?: Record<string, unknown>) =>
    ['unsubscribes', filters] as const,
  // CSV Import
  csvImport: (listId?: string, importId?: string) =>
    ['csv-import', listId, importId] as const,
  // Campaigns
  campaigns: (filters?: Record<string, unknown>) =>
    ['campaigns', filters] as const,
  campaign: (campaignId?: string) =>
    ['campaigns', 'detail', campaignId] as const,
  campaignSequences: (campaignId?: string) =>
    ['campaigns', 'sequences', campaignId] as const,
  campaignInboxes: (campaignId?: string) =>
    ['campaigns', 'inboxes', campaignId] as const,
  campaignLeads: (campaignId?: string, filters?: Record<string, unknown>) =>
    ['campaigns', 'leads', campaignId, filters] as const,
  campaignStats: (campaignId?: string) =>
    ['campaigns', 'stats', campaignId] as const,
  campaignSequenceStats: (campaignId?: string) =>
    ['campaigns', 'stats', 'sequences', campaignId] as const,
  campaignVariantStats: (campaignId?: string) =>
    ['campaigns', 'stats', 'variants', campaignId] as const,
  campaignTimelineStats: (
    campaignId?: string,
    start?: string,
    end?: string,
    interval?: string,
  ) =>
    [
      'campaigns',
      'stats',
      'timeline',
      campaignId,
      start,
      end,
      interval,
    ] as const,
  campaignValidation: (campaignId?: string) =>
    ['campaigns', 'validation', campaignId] as const,
  // Servers
  servers: (
    orgId?: string,
    clientId?: string,
    filters?: Record<string, unknown>,
  ) =>
    filters
      ? (['servers', orgId, clientId, filters] as const)
      : (['servers', orgId, clientId] as const),
  server: (orgId?: string, serverId?: string) =>
    ['servers', 'detail', orgId, serverId] as const,
  serverMailHealth: (orgId?: string, serverId?: string) =>
    ['servers', 'mail-health', orgId, serverId] as const,
  inboxImportJob: (orgId?: string, jobId?: string) =>
    ['inboxes', 'import-job', orgId, jobId] as const,
  infrastructureProviders: (orgId?: string) =>
    ['infrastructure', 'providers', orgId] as const,
  porkbunDomains: (
    orgId?: string,
    filters?: { search?: string; limit?: number },
  ) =>
    filters
      ? (['infrastructure', 'porkbun-domains', orgId, filters] as const)
      : (['infrastructure', 'porkbun-domains', orgId] as const),
  domainRegistrations: (
    orgId?: string,
    filters?: { riskLevels?: string[]; registrar?: string; inScope?: boolean },
  ) =>
    filters
      ? (['infrastructure', 'domain-registrations', orgId, filters] as const)
      : (['infrastructure', 'domain-registrations', orgId] as const),
  domainRegistrationSummary: (orgId?: string) =>
    ['infrastructure', 'domain-registrations', 'summary', orgId] as const,
  provisioningJobs: (
    orgId?: string,
    filters?: {
      clientId?: string
      serverId?: string
      status?: string
      limit?: number
    },
  ) =>
    filters
      ? (['infrastructure', 'provisioning-jobs', orgId, filters] as const)
      : (['infrastructure', 'provisioning-jobs', orgId] as const),
  provisioningJob: (orgId?: string, jobId?: string) =>
    ['infrastructure', 'provisioning-job', orgId, jobId] as const,
  // Domains
  domains: (
    orgId?: string,
    serverId?: string,
    clientId?: string,
    filters?: Record<string, unknown>,
  ) =>
    filters
      ? (['domains', orgId, serverId, clientId, filters] as const)
      : (['domains', orgId, serverId, clientId] as const),
  domain: (orgId?: string, domainId?: string) =>
    ['domains', 'detail', orgId, domainId] as const,
  // Inboxes
  inboxes: (
    orgId?: string,
    serverId?: string,
    domainId?: string,
    clientId?: string,
    filters?: Record<string, unknown>,
  ) =>
    filters
      ? (['inboxes', orgId, serverId, domainId, clientId, filters] as const)
      : (['inboxes', orgId, serverId, domainId, clientId] as const),
  inbox: (orgId?: string, inboxId?: string) =>
    ['inboxes', 'detail', orgId, inboxId] as const,
  inboxWarmupConfig: (orgId?: string, inboxId?: string) =>
    ['inboxes', 'warmup', orgId, inboxId] as const,
  inboxWarmupStats: (orgId?: string, inboxId?: string) =>
    ['inboxes', 'warmup-stats', orgId, inboxId] as const,
  inboxDailyStats: (orgId?: string, inboxId?: string) =>
    ['inboxes', 'daily-stats', orgId, inboxId] as const,
  inboxIssues: (orgId?: string, inboxId?: string) =>
    ['inboxes', 'issues', orgId, inboxId] as const,
  // Mailboxes (aggregated view)
  mailboxes: (orgId?: string, clientId?: string) =>
    clientId
      ? (['mailboxes', orgId, clientId] as const)
      : (['mailboxes', orgId] as const),
  mailboxesStats: (orgId?: string, clientId?: string) =>
    clientId
      ? (['mailboxes', 'stats', orgId, clientId] as const)
      : (['mailboxes', 'stats', orgId] as const),
  mailboxesSmartleadRefresh: (orgId?: string, clientId?: string) =>
    clientId
      ? (['mailboxes', 'smartlead-refresh', orgId, clientId] as const)
      : (['mailboxes', 'smartlead-refresh', orgId] as const),
}
