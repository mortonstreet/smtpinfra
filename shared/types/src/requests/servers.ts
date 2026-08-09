import { z } from 'zod'

// SMTP Config schema
export const SmtpConfigSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1).optional(),
  password: z.string().min(1).optional(),
  secure: z.boolean().default(true),
  tls: z.boolean().default(true),
})

export const NameserverSchema = z.object({
  host: z.string().min(1),
  ip: z.string().optional(),
  ipv6: z.string().optional(),
})

// SSH Config schema (for automated mailbox provisioning)
export const SshConfigSchema = z.object({
  host: z.string().optional(), // defaults to server.hostname if not set
  port: z.number().int().min(1).max(65535).default(22),
  username: z.string().min(1).optional(),
  // Legacy per-mail-server PowerDNS override. Shared PDNS targets are configured
  // from the backend environment.
  pdnsApiKey: z.string().optional(),
  dnsAuthority: z.enum(['shared', 'local']).optional(),
  mailboxAddCommand: z.string().min(1).optional(),
  mailboxRemoveCommand: z.string().min(1).optional(),
  // Advertised nameserver hostnames written into domain zones.
  nameservers: z.array(NameserverSchema).max(6).optional(),
})

// IMAP Config schema
export const ImapConfigSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1),
  password: z.string().min(1),
  secure: z.boolean().default(true),
  tls: z.boolean().default(true),
})

const ServerHostnameSchema = z
  .string()
  .trim()
  .min(1)
  .transform((hostname) => hostname.toLowerCase().replace(/\.+$/, ''))

const Ipv4AddressSchema = z
  .string()
  .trim()
  .regex(
    /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/,
    'Invalid IP address',
  )

// Server schemas
export const GetServersRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string().optional(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

export const GetServerRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
})

export const CreateServerRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string().optional(),
  name: z.string().min(1).max(100),
  hostname: ServerHostnameSchema,
  ipAddress: Ipv4AddressSchema,
  provider: z.string().optional(),
  smtpConfig: SmtpConfigSchema,
  imapConfig: ImapConfigSchema.optional(),
  sshConfig: SshConfigSchema.optional(),
})

export const UpdateServerRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
  clientId: z.string().nullable().optional(),
  name: z.string().min(1).max(100).optional(),
  hostname: ServerHostnameSchema.optional(),
  ipAddress: Ipv4AddressSchema.optional(),
  provider: z.string().optional(),
  smtpConfig: SmtpConfigSchema.optional(),
  imapConfig: ImapConfigSchema.optional(),
  sshConfig: SshConfigSchema.nullable().optional(),
})

export const DeleteServerRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
})

export const TestServerConnectionRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
})

export const TestServerProvisioningRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
})

export const GetServerMailHealthRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
})

export const BootstrapExistingServerRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
  publishPlatformDns: z.boolean().default(true),
  setReverseDns: z.boolean().default(true),
  installMailStack: z.boolean().default(true),
  runProvisioningTest: z.boolean().default(true),
})

// Domain schemas
export const GetDomainsRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string().optional(),
  clientId: z.string().optional(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
})

export const GetDomainRequestSchema = z.object({
  organizationId: z.string(),
  domainId: z.string(),
})

export const DnsRecordsSchema = z.object({
  a: z
    .object({
      host: z.string(),
      value: z.string(),
    })
    .optional(),
  aaaa: z
    .object({
      host: z.string(),
      values: z.array(z.string()),
    })
    .optional(),
  nameservers: z.array(NameserverSchema).optional(),
  spf: z.string().optional(),
  dkim: z
    .object({
      selector: z.string(),
      publicKey: z.string(),
      host: z.string().optional(),
    })
    .optional(),
  dmarc: z.string().optional(),
  urlForwarding: z
    .object({
      status: z.enum(['configured', 'pending']),
      target: z.string(),
      hosts: z.array(z.string()),
      source: z.enum(['request', 'client']).optional(),
      dnsTarget: z
        .object({
          type: z.enum(['A', 'CNAME']),
          values: z.array(z.string()),
        })
        .optional(),
      error: z.string().optional(),
    })
    .nullable()
    .optional(),
  mx: z
    .array(
      z.object({
        priority: z.number(),
        host: z.string(),
      }),
    )
    .optional(),
})

const DOMAIN_NAME_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

const DomainNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(DOMAIN_NAME_PATTERN, 'Invalid domain name')

const ForwardingPrimaryDomainSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .transform((value) => {
    const trimmed = value.trim()
    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`

    try {
      return new URL(withProtocol).hostname.toLowerCase().replace(/\.+$/, '')
    } catch {
      return trimmed
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/\.+$/, '')
    }
  })
  .refine((value) => value.length <= 253 && DOMAIN_NAME_PATTERN.test(value), {
    message: 'Invalid primary domain',
  })

export const CreateDomainRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
  clientId: z.string().optional(),
  name: DomainNameSchema,
  primaryDomain: ForwardingPrimaryDomainSchema.optional(),
  dnsRecords: DnsRecordsSchema.optional(),
  updateRegistrarNameservers: z.boolean().optional(),
})

export const UpdateDomainRequestSchema = z.object({
  organizationId: z.string(),
  domainId: z.string(),
  clientId: z.string().nullable().optional(),
  dnsRecords: DnsRecordsSchema.optional(),
})

export const DeleteDomainRequestSchema = z.object({
  organizationId: z.string(),
  domainId: z.string(),
})

export const VerifyDomainDnsRequestSchema = z.object({
  organizationId: z.string(),
  domainId: z.string(),
  updateRegistrarNameservers: z.boolean().optional(),
})

export const BulkDomainInboxNameSchema = z.object({
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
})

export const BulkImportDomainsRequestSchema = z.object({
  organizationId: z.string(),
  csvContent: z.string().min(1),
  serverId: z.string().optional(),
  clientId: z.string().optional(),
  primaryDomain: ForwardingPrimaryDomainSchema.optional(),
  skipExisting: z.boolean().default(true),
  waitForProvisioning: z.boolean().default(false),
  autoCreateInboxes: z.boolean().default(true),
  updateRegistrarNameservers: z.boolean().optional(),
  inboxNames: z.array(BulkDomainInboxNameSchema).max(4).optional(),
  inboxFirstName: z.string().trim().min(1).optional(),
  inboxLastName: z.string().trim().min(1).optional(),
})

export const BulkDomainOperationRequestSchema = z
  .object({
    organizationId: z.string(),
    domainIds: z.array(z.string()).min(1).max(1000),
    action: z.enum(['assign_client', 'clear_client', 'delete']),
    clientId: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'assign_client' && !data.clientId) {
      ctx.addIssue({
        code: 'custom',
        message: 'clientId is required when assigning domains to a client',
        path: ['clientId'],
      })
    }
  })

// Inbox schemas
export const GetInboxesRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string().optional(),
  domainId: z.string().optional(),
  clientId: z.string().optional(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
})

export const GetInboxRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
})

export const SmtpCredentialsSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
})

export const SendingLimitsSchema = z.object({
  dailyLimit: z.number().int().min(1).default(100),
  hourlyLimit: z.number().int().min(1).default(20),
  minDelay: z.number().int().min(0).default(60),
  maxDelay: z.number().int().min(0).default(180),
})

export const WarmupConfigSchema = z.object({
  enabled: z.boolean().default(false),
  dailyTarget: z.number().int().min(1).default(50),
  totalWarmupPerDay: z.number().int().min(1).default(40),
  dailyRampUp: z.number().int().min(1).default(3),
  replyRatePercent: z.number().int().min(0).max(100).default(30),
  currentDay: z.number().int().min(0).default(0),
  startDate: z.string().optional(),
})

export const CreateInboxRequestSchema = z.object({
  organizationId: z.string(),
  serverId: z.string(),
  domainId: z.string(),
  clientId: z.string().optional(),
  email: z.string().email(),
  displayName: z.string().min(1).max(100),
  smtpCredentials: SmtpCredentialsSchema.optional(),
  imapCredentials: SmtpCredentialsSchema.optional(),
  sendingLimits: SendingLimitsSchema.optional(),
  warmupConfig: WarmupConfigSchema.optional(),
})

export const UpdateInboxRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
  displayName: z.string().min(1).max(100).optional(),
  smtpCredentials: SmtpCredentialsSchema.optional(),
  imapCredentials: SmtpCredentialsSchema.optional(),
  status: z.enum(['active', 'paused', 'disabled']).optional(),
  sendingLimits: SendingLimitsSchema.optional(),
  warmupConfig: WarmupConfigSchema.optional(),
})

export const DeleteInboxRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
})

export const BulkImportInboxesRequestSchema = z
  .object({
    organizationId: z.string(),
    domains: z.string().trim().optional(),
    csvContent: z.string().trim().optional(),
    serverId: z.string().trim().optional(),
    clientId: z.string().optional(),
    primaryDomain: ForwardingPrimaryDomainSchema.optional(),
    inboxNames: z.array(BulkDomainInboxNameSchema).max(4).optional(),
    firstName: z.string().trim().min(1).default('firstname'),
    lastName: z.string().trim().min(1).default('lastname'),
    skipExisting: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    const hasDomains = Boolean(data.domains?.trim())
    const hasCsv = Boolean(data.csvContent?.trim())

    if (!hasDomains && !hasCsv) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['domains'],
        message: 'Provide either domains or csvContent.',
      })
    }

    if (hasDomains && hasCsv) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['csvContent'],
        message: 'Choose either domains or csvContent, not both.',
      })
    }

    if (hasDomains && !data.serverId?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['serverId'],
        message: 'Server is required when importing domains.',
      })
    }
  })

export const GetBulkImportInboxesJobRequestSchema = z.object({
  organizationId: z.string(),
  jobId: z.string(),
})

// Warmup management schemas
export const ConfigureWarmupRequestSchema = z
  .object({
    organizationId: z.string(),
    inboxId: z.string(),
    enabled: z.boolean().optional(),
    provider: z.enum(['seed_pool', 'smartlead']).optional(),
    // Seed pool options
    dailyTarget: z.number().int().min(1).max(500).optional(),
    totalWarmupPerDay: z.number().int().min(1).max(100).optional(),
    dailyRampUp: z.number().int().min(1).max(20).optional(),
    replyRatePercent: z.number().int().min(0).max(100).optional(),
    // Smartlead options (populated by backend after registering the account)
    smartleadAccountId: z.number().int().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.provider === 'smartlead' &&
      data.dailyRampUp !== undefined &&
      data.dailyRampUp < 5
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dailyRampUp'],
        message: 'Smartlead requires daily ramp up to be at least 5.',
      })
    }

    if (
      data.provider === 'smartlead' &&
      data.replyRatePercent !== undefined &&
      data.replyRatePercent < 20
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['replyRatePercent'],
        message: 'Smartlead requires reply rate to be at least 20%.',
      })
    }
  })

export const ToggleWarmupRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
  enabled: z.boolean(),
})

export const GetInboxWarmupStatsRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
  days: z.number().int().min(1).max(30).default(7),
})

export const GetDailyStatsRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
})

export const GetInboxIssuesRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
})

export const TestInboxConnectionRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
})

export const BulkInboxOperationRequestSchema = z.object({
  organizationId: z.string(),
  action: z.enum([
    'enable_warmup',
    'disable_warmup',
    'check_connection',
    'repair_connection',
    'delete',
    'pause',
    'resume',
  ]),
  inboxIds: z.array(z.string()).min(1).max(1000),
})

export const BulkRegisterSmartleadRequestSchema = z.object({
  organizationId: z.string(),
  inboxIds: z.array(z.string()).min(1).max(1000),
  totalWarmupPerDay: z.number().int().min(1).max(50).default(15),
  dailyRampUp: z.number().int().min(5).max(20).default(5),
  replyRatePercent: z.number().int().min(20).max(100).default(30),
})

export const ExportSmartleadCsvRequestSchema = z.object({
  organizationId: z.string(),
  inboxIds: z.array(z.string()).min(1).max(1000),
  repairBeforeExport: z.boolean().default(true),
})

export const SendInboxEmailRequestSchema = z.object({
  organizationId: z.string(),
  inboxId: z.string(),
  to: z.string().min(1),
  subject: z.string().min(1),
  body: z.string().min(1),
})

// Mailboxes aggregated view
export const GetMailboxesRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string().optional(),
})

export const GetMailboxesStatsRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string().optional(),
})

export const RefreshMailboxesSmartleadRequestSchema = z.object({
  organizationId: z.string(),
  clientId: z.string().optional(),
})

// Type exports
export type SmtpConfig = z.infer<typeof SmtpConfigSchema>
export type Nameserver = z.infer<typeof NameserverSchema>
export type SshConfig = z.infer<typeof SshConfigSchema>
export type ImapConfig = z.infer<typeof ImapConfigSchema>
export type GetServersRequest = z.infer<typeof GetServersRequestSchema>
export type GetServerRequest = z.infer<typeof GetServerRequestSchema>
export type CreateServerRequest = z.infer<typeof CreateServerRequestSchema>
export type UpdateServerRequest = z.infer<typeof UpdateServerRequestSchema>
export type DeleteServerRequest = z.infer<typeof DeleteServerRequestSchema>
export type TestServerConnectionRequest = z.infer<
  typeof TestServerConnectionRequestSchema
>
export type TestServerProvisioningRequest = z.infer<
  typeof TestServerProvisioningRequestSchema
>
export type GetServerMailHealthRequest = z.infer<
  typeof GetServerMailHealthRequestSchema
>
export type BootstrapExistingServerRequest = z.infer<
  typeof BootstrapExistingServerRequestSchema
>
export type GetDomainsRequest = z.infer<typeof GetDomainsRequestSchema>
export type GetDomainRequest = z.infer<typeof GetDomainRequestSchema>
export type CreateDomainRequest = z.infer<typeof CreateDomainRequestSchema>
export type UpdateDomainRequest = z.infer<typeof UpdateDomainRequestSchema>
export type DeleteDomainRequest = z.infer<typeof DeleteDomainRequestSchema>
export type VerifyDomainDnsRequest = z.infer<
  typeof VerifyDomainDnsRequestSchema
>
export type BulkImportDomainsRequest = z.infer<
  typeof BulkImportDomainsRequestSchema
>
export type BulkDomainOperationRequest = z.infer<
  typeof BulkDomainOperationRequestSchema
>
export type GetInboxesRequest = z.infer<typeof GetInboxesRequestSchema>
export type GetInboxRequest = z.infer<typeof GetInboxRequestSchema>
export type CreateInboxRequest = z.infer<typeof CreateInboxRequestSchema>
export type UpdateInboxRequest = z.infer<typeof UpdateInboxRequestSchema>
export type DeleteInboxRequest = z.infer<typeof DeleteInboxRequestSchema>
export type BulkImportInboxesRequest = z.infer<
  typeof BulkImportInboxesRequestSchema
>
export type GetBulkImportInboxesJobRequest = z.infer<
  typeof GetBulkImportInboxesJobRequestSchema
>
export type SendingLimits = z.infer<typeof SendingLimitsSchema>
export type WarmupConfig = z.infer<typeof WarmupConfigSchema>
export type ConfigureWarmupRequest = z.infer<
  typeof ConfigureWarmupRequestSchema
>
export type ToggleWarmupRequest = z.infer<typeof ToggleWarmupRequestSchema>
export type GetInboxWarmupStatsRequest = z.infer<
  typeof GetInboxWarmupStatsRequestSchema
>
export type GetDailyStatsRequest = z.infer<typeof GetDailyStatsRequestSchema>
export type GetInboxIssuesRequest = z.infer<typeof GetInboxIssuesRequestSchema>
export type TestInboxConnectionRequest = z.infer<
  typeof TestInboxConnectionRequestSchema
>
export type BulkInboxOperationRequest = z.infer<
  typeof BulkInboxOperationRequestSchema
>
export type BulkRegisterSmartleadRequest = z.infer<
  typeof BulkRegisterSmartleadRequestSchema
>
export type ExportSmartleadCsvRequest = z.infer<
  typeof ExportSmartleadCsvRequestSchema
>
export type GetMailboxesRequest = z.infer<typeof GetMailboxesRequestSchema>
export type GetMailboxesStatsRequest = z.infer<
  typeof GetMailboxesStatsRequestSchema
>
export type RefreshMailboxesSmartleadRequest = z.infer<
  typeof RefreshMailboxesSmartleadRequestSchema
>
export type SendInboxEmailRequest = z.infer<typeof SendInboxEmailRequestSchema>
