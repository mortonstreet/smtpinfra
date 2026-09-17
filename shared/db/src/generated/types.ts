import type { ColumnType } from 'kysely'
export type Generated<T> =
  T extends ColumnType<infer S, infer I, infer U>
    ? ColumnType<S, I | undefined, U>
    : ColumnType<T, T | undefined, T>
export type Timestamp = ColumnType<Date, Date | string, Date | string>

export type Account = {
  id: string
  accountId: string
  providerId: string
  userId: string
  accessToken: string | null
  refreshToken: string | null
  idToken: string | null
  accessTokenExpiresAt: Timestamp | null
  refreshTokenExpiresAt: Timestamp | null
  scope: string | null
  password: string | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type ApiKey = {
  id: string
  organizationId: string
  name: string
  keyHash: string
  keyPrefix: string
  lastUsedAt: Timestamp | null
  expiresAt: Timestamp | null
  createdAt: Generated<Timestamp>
}
export type BlockListEntry = {
  id: string
  organizationId: string
  type: string
  value: string
  reason: string | null
  addedBy: string | null
  createdAt: Generated<Timestamp>
}
export type BounceLog = {
  id: string
  organizationId: string
  inboxId: string | null
  emailSendLogId: string | null
  bounceType: string
  bounceCode: string | null
  bounceMessage: string | null
  recipientEmail: string
  metadata: Generated<unknown>
  createdAt: Generated<Timestamp>
}
export type Campaign = {
  id: string
  organizationId: string
  name: string
  status: Generated<string>
  schedule: Generated<unknown>
  settings: Generated<unknown>
  stats: Generated<unknown>
  listId: string | null
  startedAt: Timestamp | null
  pausedAt: Timestamp | null
  completedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type CampaignInbox = {
  id: string
  campaignId: string
  inboxId: string
  isActive: Generated<boolean>
  createdAt: Generated<Timestamp>
}
export type CampaignLead = {
  id: string
  campaignId: string
  leadId: string
  status: Generated<string>
  currentStep: Generated<number>
  nextSendAt: Timestamp | null
  completedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type Client = {
  id: string
  organizationId: string
  name: string
  slug: string
  description: string | null
  primaryDomain: string | null
  privacyPolicyUrl: string | null
  whoisStatus: Generated<string>
  smartleadApiKey: string | null
  smartleadIsActive: Generated<boolean>
  smartleadLastVerifiedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type ClientDnsNamespace = {
  id: string
  organizationId: string
  clientId: string
  baseDomain: string
  nameservers: unknown
  status: Generated<string>
  metadata: Generated<unknown>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type ClientServerSequence = {
  id: string
  organizationId: string
  clientId: string
  label: string
  nextIteration: Generated<number>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type CreditTransaction = {
  id: string
  organizationId: string
  paymentInvoiceId: string
  amount: number
  type: string
  metadata: unknown
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type CsvImport = {
  id: string
  organizationId: string
  listId: string
  fileName: string
  totalRows: Generated<number>
  processedRows: Generated<number>
  importedCount: Generated<number>
  skippedCount: Generated<number>
  duplicateCount: Generated<number>
  errorCount: Generated<number>
  columnMapping: Generated<unknown>
  status: Generated<string>
  errors: Generated<unknown>
  createdAt: Generated<Timestamp>
  completedAt: Timestamp | null
}
export type DeliverabilitySignal = {
  id: string
  organizationId: string
  clientId: string | null
  serverId: string | null
  domainId: string | null
  inboxId: string | null
  source: string
  metric: string
  value: number
  dimensions: Generated<unknown>
  occurredAt: Timestamp
  createdAt: Generated<Timestamp>
}
export type DnsTarget = {
  id: string
  organizationId: string
  name: string
  host: string
  port: Generated<number>
  publicIp: string | null
  encryptedApiKey: string | null
  nameserverHost: string | null
  isActive: Generated<boolean>
  isDefault: Generated<boolean>
  metadata: Generated<unknown>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type Domain = {
  id: string
  organizationId: string
  serverId: string
  clientId: string | null
  name: string
  dnsRecords: unknown
  dnsStatus: Generated<unknown>
  verifiedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type DomainHealth = {
  id: string
  domainId: string
  authStatus: unknown
  metrics: Generated<unknown>
  checkedAt: Timestamp
  createdAt: Generated<Timestamp>
}
export type Email = {
  id: string
  organizationId: string
  campaignId: string
  sequenceId: string
  variantId: string
  leadId: string
  inboxId: string
  toAddress: string
  subject: string
  body: string
  status: Generated<string>
  messageId: string | null
  sentAt: Timestamp | null
  deliveredAt: Timestamp | null
  openedAt: Timestamp | null
  clickedAt: Timestamp | null
  repliedAt: Timestamp | null
  bouncedAt: Timestamp | null
  bounceType: string | null
  replyClassification: string | null
  createdAt: Generated<Timestamp>
}
export type EmailSendLog = {
  id: string
  organizationId: string
  inboxId: string | null
  campaignId: string | null
  toEmail: string
  subject: string | null
  status: string
  provider: string | null
  messageId: string | null
  errorMessage: string | null
  metadata: Generated<unknown>
  sentAt: Generated<Timestamp>
  createdAt: Generated<Timestamp>
}
export type EmailThread = {
  id: string
  organizationId: string
  contactEmail: string
  contactName: string | null
  lastEmailAt: Timestamp
  emailCount: Generated<number>
  unreadCount: Generated<number>
  isStarred: Generated<boolean>
  isArchived: Generated<boolean>
  isImportant: Generated<boolean>
  isSnoozed: Generated<boolean>
  snoozeUntil: Timestamp | null
  reminderAt: Timestamp | null
  reminderNote: string | null
  isTracked: Generated<boolean>
  folderId: string | null
  leadId: string | null
  campaignIds: Generated<string[]>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type Example = {
  id: string
  name: string
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type InboundEmail = {
  id: string
  organizationId: string
  inboxId: string
  threadId: string
  fromAddress: string
  toAddress: string
  subject: string
  bodyPreview: string
  bodyHtml: string | null
  bodyText: string
  messageId: string | null
  inReplyTo: string | null
  campaignId: string | null
  leadId: string | null
  isRead: Generated<boolean>
  isStarred: Generated<boolean>
  isArchived: Generated<boolean>
  /**
   * IMAP folder the message was read from (INBOX, Sent, Junk, ...).
   */
  folder: Generated<string>
  /**
   * 'inbound' or 'outbound' — whether the mailbox received or sent this.
   */
  direction: Generated<string>
  /**
   * Landed in a junk/spam folder, a direct deliverability signal.
   */
  isSpam: Generated<boolean>
  receivedAt: Timestamp
  createdAt: Generated<Timestamp>
}
export type Inbox = {
  id: string
  organizationId: string
  serverId: string
  domainId: string
  clientId: string | null
  email: string
  displayName: string
  smtpCredentials: unknown
  imapCredentials: unknown | null
  status: Generated<string>
  warmupConfig: unknown | null
  sendingLimits: unknown
  stats: Generated<unknown>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type InboxDailyStats = {
  id: string
  inboxId: string
  date: Timestamp
  sentCount: Generated<number>
  warmupSent: Generated<number>
  campaignSent: Generated<number>
  failedCount: Generated<number>
  openedCount: Generated<number>
  repliedCount: Generated<number>
  bouncedCount: Generated<number>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type InboxIssue = {
  id: string
  organizationId: string
  inboxId: string
  type: string
  severity: Generated<string>
  message: string
  details: Generated<unknown>
  resolvedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type InfrastructureProvider = {
  id: string
  organizationId: string
  provider: string
  name: string
  encryptedApiKey: string
  config: Generated<unknown>
  isActive: Generated<boolean>
  lastVerifiedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type Integration = {
  id: string
  organizationId: string
  provider: string
  apiKey: string
  isActive: Generated<boolean>
  lastVerifiedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type Invitation = {
  id: string
  organizationId: string
  email: string
  role: string | null
  status: string
  expiresAt: Timestamp
  createdAt: Timestamp
  inviterId: string
  clerkInvitationId: string | null
}
export type IpAddress = {
  id: string
  organizationId: string
  serverId: string
  address: string
  type: Generated<string>
  status: Generated<string>
  reputationScore: number | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type IpReputation = {
  id: string
  ipAddressId: string
  score: number
  blacklistStatus: Generated<unknown>
  metrics: Generated<unknown>
  checkedAt: Timestamp
  createdAt: Generated<Timestamp>
}
export type Lead = {
  id: string
  organizationId: string
  listId: string
  email: string
  firstName: string | null
  lastName: string | null
  company: string | null
  phone: string | null
  website: string | null
  location: string | null
  customFields: Generated<unknown>
  tags: Generated<string[]>
  status: Generated<string>
  source: string | null
  dealValue: string | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type LeadActivity = {
  id: string
  leadId: string
  type: string
  campaignId: string | null
  metadata: Generated<unknown>
  createdAt: Generated<Timestamp>
}
export type List = {
  id: string
  organizationId: string
  name: string
  description: string | null
  leadCount: Generated<number>
  importedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type Log = {
  id: string
  organizationId: string
  level: string
  category: string
  message: string
  metadata: Generated<unknown>
  createdAt: Generated<Timestamp>
}
export type MailboxAuth = {
  email: string
  domain: string
  serverId: string
  passwordHash: string
  maildir: string
  active: Generated<boolean>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type Member = {
  id: string
  organizationId: string
  userId: string
  role: string
  createdAt: Timestamp
  clerkMembershipId: string | null
}
export type Notification = {
  id: string
  userId: string
  title: string
  message: string
  link: string | null
  readAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Generated<Timestamp>
}
export type Organization = {
  id: string
  name: string
  slug: string
  logo: string | null
  createdAt: Timestamp
  metadata: string | null
  clerkOrgId: string | null
  settings: unknown | null
}
export type ProviderDeliverability = {
  id: string
  organizationId: string
  provider: string
  date: Timestamp
  sent: Generated<number>
  delivered: Generated<number>
  bounced: Generated<number>
  opened: Generated<number>
  deliveryRate: Generated<number>
  createdAt: Generated<Timestamp>
}
export type ProvisioningJob = {
  id: string
  organizationId: string
  clientId: string | null
  serverId: string | null
  infrastructureProviderId: string | null
  type: string
  status: Generated<string>
  currentStep: string | null
  input: Generated<unknown>
  result: Generated<unknown>
  errorMessage: string | null
  startedAt: Timestamp | null
  completedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type ReplyDraft = {
  id: string
  organizationId: string
  threadId: string
  inboxId: string
  toAddress: string
  subject: string
  body: string
  inReplyTo: string | null
  ccAddresses: Generated<string[]>
  bccAddresses: Generated<string[]>
  scheduledAt: Timestamp | null
  createdByUserId: string | null
  status: Generated<string>
  sentAt: Timestamp | null
  errorMessage: string | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type ReputationAlert = {
  id: string
  organizationId: string
  type: string
  severity: string
  resourceType: string
  resourceId: string
  message: string
  details: Generated<unknown>
  acknowledgedAt: Timestamp | null
  createdAt: Generated<Timestamp>
}
export type RotationPlan = {
  id: string
  organizationId: string
  /**
   * proposed | approved | running | awaiting_cutover | draining | complete | failed | rolled_back
   */
  status: Generated<string>
  /**
   * Why the rotation was proposed, captured at propose time so the decision
   * can be reviewed later against what was true then.
   */
  trigger: Generated<unknown>
  /**
   * Servers being replaced, and the ones replacing them.
   */
  sourceServerId: string | null
  targetServerIds: Generated<string[]>
  /**
   * Which domains land on which new server.
   */
  assignment: Generated<unknown>
  /**
   * Guardrails in force for this plan.
   */
  constraints: Generated<unknown>
  approvedBy: string | null
  approvedAt: Timestamp | null
  startedAt: Timestamp | null
  completedAt: Timestamp | null
  failureReason: string | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type RotationStep = {
  id: string
  planId: string
  /**
   * Execution order within the plan.
   */
  sequence: number
  /**
   * provision | bootstrap | preflight | split | mailboxes | dns | cutover |
   * repoint | drain | warm | retire
   */
  step: string
  /**
   * pending | running | complete | failed | skipped
   */
  status: Generated<string>
  /**
   * True when this step cannot be undone once it has run.
   */
  irreversible: Generated<boolean>
  input: Generated<unknown>
  output: Generated<unknown>
  error: string | null
  startedAt: Timestamp | null
  endedAt: Timestamp | null
  createdAt: Generated<Timestamp>
}
export type Sequence = {
  id: string
  campaignId: string
  stepNumber: number
  delayDays: Generated<number>
  delayHours: Generated<number>
  stats: Generated<unknown>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type SequenceVariant = {
  id: string
  sequenceId: string
  label: string
  weight: Generated<number>
  subject: string
  body: string
  stats: Generated<unknown>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type Server = {
  id: string
  organizationId: string
  clientId: string | null
  name: string
  hostname: string
  ipAddress: string
  provider: string | null
  /**
   * 'mail' or 'dns'. A DNS host runs PowerDNS and no mail stack at all, so it
   * cannot be burned by sending. Separating the roles is what stops a
   * deprovision from taking every domain offline along with the mail.
   */
  role: Generated<string>
  status: Generated<string>
  smtpConfig: unknown
  imapConfig: unknown | null
  sshConfig: unknown | null
  lastCheckedAt: Timestamp | null
  errorMessage: string | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type ServerConnectionLog = {
  id: string
  organizationId: string
  serverId: string | null
  connectionType: string
  status: string
  responseTime: number | null
  errorMessage: string | null
  metadata: Generated<unknown>
  createdAt: Generated<Timestamp>
}
export type Session = {
  id: string
  expiresAt: Timestamp
  token: string
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
  ipAddress: string | null
  userAgent: string | null
  userId: string
  activeOrganizationId: string | null
  impersonatedBy: string | null
}
export type Subscription = {
  id: string
  plan: string
  referenceId: string
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  status: Generated<string | null>
  periodStart: Timestamp | null
  periodEnd: Timestamp | null
  trialStart: Timestamp | null
  trialEnd: Timestamp | null
  cancelAtPeriodEnd: Generated<boolean | null>
  seats: number | null
}
export type ThreadLabel = {
  id: string
  organizationId: string
  name: string
  color: Generated<string>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type ThreadLabelAssignment = {
  id: string
  threadId: string
  labelId: string
  createdAt: Generated<Timestamp>
}
export type UniboxFolder = {
  id: string
  organizationId: string
  name: string
  icon: string | null
  color: string | null
  sortOrder: Generated<number>
  isSystem: Generated<boolean>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type UniboxSavedView = {
  id: string
  organizationId: string
  userId: string
  name: string
  filters: Generated<unknown>
  sortOrder: Generated<number>
  isShared: Generated<boolean>
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type UnsubscribeEntry = {
  id: string
  organizationId: string
  email: string
  campaignId: string | null
  reason: string | null
  unsubscribedAt: Generated<Timestamp>
}
export type User = {
  id: string
  createdAt: Generated<Timestamp>
  updatedAt: Generated<Timestamp>
  email: string
  emailVerified: Generated<boolean>
  name: string | null
  image: string | null
  clerkUserId: string | null
  stripeCustomerId: string | null
  lastActiveOrganizationId: string | null
  role: string | null
  banned: Generated<boolean | null>
  banReason: string | null
  banExpires: Timestamp | null
}
export type Verification = {
  id: string
  identifier: string
  value: string
  expiresAt: Timestamp
  createdAt: Generated<Timestamp>
  updatedAt: Generated<Timestamp>
}
export type WarmupStats = {
  id: string
  inboxId: string
  date: Timestamp
  sent: Generated<number>
  inbox: Generated<number>
  spam: Generated<number>
  replies: Generated<number>
  inboxRate: Generated<number>
  createdAt: Generated<Timestamp>
}
export type DB = {
  account: Account
  api_key: ApiKey
  block_list_entry: BlockListEntry
  bounce_log: BounceLog
  campaign: Campaign
  campaign_inbox: CampaignInbox
  campaign_lead: CampaignLead
  client: Client
  client_dns_namespace: ClientDnsNamespace
  client_server_sequence: ClientServerSequence
  credit_transaction: CreditTransaction
  csv_import: CsvImport
  deliverability_signal: DeliverabilitySignal
  dns_target: DnsTarget
  domain: Domain
  domain_health: DomainHealth
  email: Email
  email_send_log: EmailSendLog
  email_thread: EmailThread
  example: Example
  inbound_email: InboundEmail
  inbox: Inbox
  inbox_daily_stats: InboxDailyStats
  inbox_issue: InboxIssue
  infrastructure_provider: InfrastructureProvider
  integration: Integration
  invitation: Invitation
  ip_address: IpAddress
  ip_reputation: IpReputation
  lead: Lead
  lead_activity: LeadActivity
  list: List
  log: Log
  mailbox_auth: MailboxAuth
  member: Member
  notification: Notification
  organization: Organization
  provider_deliverability: ProviderDeliverability
  provisioning_job: ProvisioningJob
  reply_draft: ReplyDraft
  reputation_alert: ReputationAlert
  rotation_plan: RotationPlan
  rotation_step: RotationStep
  sequence: Sequence
  sequence_variant: SequenceVariant
  server: Server
  server_connection_log: ServerConnectionLog
  session: Session
  subscription: Subscription
  thread_label: ThreadLabel
  thread_label_assignment: ThreadLabelAssignment
  unibox_folder: UniboxFolder
  unibox_saved_view: UniboxSavedView
  unsubscribe_entry: UnsubscribeEntry
  user: User
  verification: Verification
  warmup_stats: WarmupStats
}
