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
export type BlacklistEvent = {
  id: Generated<number>
  target: string
  target_type: string | null
  rbl: string
  event: string
  response: string | null
  detected_at: Generated<Timestamp | null>
}
export type BlacklistListing = {
  id: string
  organizationId: string
  /**
   * 'ip' or 'domain'.
   */
  targetType: string
  target: string
  /**
   * Display name, matching `rbl-monitor/checker.py` and `RBL_ZONES`.
   */
  zone: string
  /**
   * 1 sets `ip_address.status` and pages; 2 warns; 3 is tracked and scored at
   * zero — UCEPROTECT L2/L3 fire on a neighbour's traffic and the new-domain
   * lists fire on every domain we register.
   */
  severityTier: Generated<number>
  listedAt: Timestamp
  /**
   * Null while listed. Set when the zone actually answered clean — never on a
   * lookup error, which says nothing about the target.
   */
  delistedAt: Timestamp | null
  lastSeenAt: Timestamp
  lastResponse: string | null
  delistUrl: string | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type BlacklistStatus = {
  target: string
  target_type: string | null
  rbl: string
  listed: boolean
  status: Generated<string>
  response: string | null
  error: string | null
  response_time_ms: number | null
  last_checked: Timestamp
  first_listed_at: Timestamp | null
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
export type DkimKey = {
  id: string
  organizationId: string
  domainId: string | null
  domain: string
  selector: string
  /**
   * Kept beside the private key so a restore can confirm the pair still
   * matches what DNS publishes before writing to a host. A backup that does
   * not match the published record is worse than none: restoring it produces
   * signatures that fail everywhere, silently.
   */
  publicKey: string
  /**
   * Encrypted with the platform ENCRYPTION_KEY. Reversible by design, unlike
   * `mailbox_auth`'s Dovecot-verifiable hash — it has to be replayable onto a
   * rebuilt host.
   */
  privateKeyEncrypted: string
  /**
   * Null once that server is gone, which is the case this table exists for.
   */
  serverId: string | null
  backedUpAt: Generated<Timestamp>
  /**
   * When the published DNS record was last confirmed to match this key.
   */
  verifiedAt: Timestamp | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
}
export type DmarcReport = {
  id: string
  organizationId: string
  /**
   * Null when the report names a domain we hold no row for. Kept anyway: a
   * report for a domain we do not own is how you learn someone sends as it.
   */
  domainId: string | null
  orgName: string
  orgEmail: string | null
  /**
   * The reporter's own identifier, unique only within that reporter.
   */
  reportId: string
  dateRangeBegin: Timestamp
  dateRangeEnd: Timestamp
  policyDomain: string
  policyP: string | null
  policySp: string | null
  policyPct: number | null
  policyAdkim: string | null
  policyAspf: string | null
  totalMessages: Generated<number>
  passingMessages: Generated<number>
  failingMessages: Generated<number>
  /**
   * Failures from an IP the estate owns — our misconfiguration.
   */
  failingKnown: Generated<number>
  /**
   * Failures from an IP it does not — possible spoofing. Opposite remedy, so
   * the split is resolved at ingest rather than re-derived at read time.
   */
  failingUnknown: Generated<number>
  receivedAt: Timestamp
  ingestMailboxId: string | null
  createdAt: Generated<Timestamp>
}
export type DmarcReportRecord = {
  id: string
  reportRowId: string
  organizationId: string
  sourceIp: string
  count: Generated<number>
  /**
   * Evaluated policy — the receiver's decision.
   */
  disposition: string | null
  dkimResult: string | null
  spfResult: string | null
  headerFrom: string | null
  /**
   * Auth results — what actually happened, which is not the same thing. A
   * message can carry `dkimResult=pass` from a local override while its DKIM
   * auth result is a fail.
   */
  dkimDomain: string | null
  dkimSelector: string | null
  dkimAuthResult: string | null
  spfDomain: string | null
  spfAuthResult: string | null
  isKnownSource: Generated<boolean>
  /**
   * DMARC passes when *either* identifier aligns and passes.
   */
  aligned: Generated<boolean>
  createdAt: Generated<Timestamp>
}
export type DnsTarget = {
  id: string
  organizationId: string
  name: string
  host: string
  port: Generated<number>
  /**
   * SSH user for this host.
   *
   * Mail servers are built with a `provision` user; DNS hosts are built with
   * the Hetzner account keys installed for root and no `provision` user at
   * all. Without this the target resolver emitted `{host, port}` only,
   * `execSsh` fell through to its `provision` default, and every zone write to
   * a nameserver failed authentication — which surfaced as DKIM records that
   * could not be published rather than as an access problem.
   */
  username: Generated<string>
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
export type DomainRegistration = {
  id: string
  organizationId: string
  /**
   * Normalized: lowercase, no trailing dot.
   */
  domain: string
  registrar: Generated<string>
  /**
   * Set when this name is also a sending domain here. Null means the registrar
   * holds it but the platform does not use it — which is worth seeing, not
   * worth hiding.
   */
  domainId: string | null
  /**
   * The registrar's own word, verbatim: ACTIVE, EXPIRED, ...
   */
  status: Generated<string>
  expiresAt: Timestamp | null
  registeredAt: Timestamp | null
  /**
   * Registrar-side configuration. `autoRenew` being true is not a guarantee:
   * eleven of the thirteen that lapsed had it on and the charge failed anyway,
   * so it is recorded as a fact to compare against `status`, not as an
   * assurance.
   */
  autoRenew: Generated<boolean>
  securityLock: Generated<boolean>
  whoisPrivacy: Generated<boolean>
  /**
   * Nameservers as the registrar reports them, and when that was last checked.
   * Null rather than empty when never synced: the registrar's list endpoint
   * does not return nameservers, so these come from a separate per-domain call
   * that the daily sweep does not make. "Not checked" and "none set" must not
   * look alike.
   */
  nameservers: Generated<unknown>
  nameserversSyncedAt: Timestamp | null
  labels: Generated<unknown>
  /**
   * Whether this platform cares about renewing it. The registrar account holds
   * parked brands and side projects that expire harmlessly; alerting on those
   * buries the ones carrying mailboxes. See `classifyScope`.
   */
  inScope: Generated<boolean>
  /**
   * Why it is in or out, in a few words, so a row can explain itself.
   */
  scopeReason: Generated<string>
  /**
   * Derived at sync time so a query can filter on it without recomputing:
   * expired | critical | warning | ok | unknown.
   */
  riskLevel: Generated<string>
  /**
   * Whole days until expiry at last sync. Negative once lapsed.
   */
  daysToExpiry: number | null
  lastSyncedAt: Timestamp
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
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
export type IngestMailbox = {
  id: string
  organizationId: string
  address: string
  /**
   * dmarc_rua | tlsrpt | fbl | postmaster | abuse
   */
  role: string
  /**
   * The domain whose reports land here, when the mailbox is per-domain.
   * Null for a shared collector serving many domains.
   */
  domainId: string | null
  /**
   * Host that actually holds the mailbox.
   */
  serverId: string | null
  imapHost: string | null
  imapPort: Generated<number>
  /**
   * Encrypted with the platform ENCRYPTION_KEY, unlike `mailbox_auth`'s
   * Dovecot-verifiable hash — this one has to be replayable to log in.
   */
  imapPasswordEncrypted: string | null
  /**
   * Poller bookmarks. `lastUid` is per-mailbox and meaningless across a
   * re-provision, so it resets when the mailbox is recreated.
   */
  lastPolledAt: Timestamp | null
  lastUid: number | null
  /**
   * The highest UID whose *parse* succeeded, which is not the same as the
   * highest fetched. A report we could not parse must not be skipped forever
   * by a bookmark that moved past it.
   */
  lastParsedUid: number | null
  lastError: string | null
  active: Generated<boolean>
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
export type MonitoredTarget = {
  id: Generated<number>
  value: string
  type: string
  label: string | null
  active: Generated<boolean | null>
  organization_id: string | null
  client_id: string | null
  metadata: Generated<unknown | null>
  created_at: Generated<Timestamp | null>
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
export type RblAlertLog = {
  id: Generated<number>
  event_id: number
  channel: string
  sent_at: Generated<Timestamp | null>
}
export type RecipientDomain = {
  domain: string
  /**
   * Google | Microsoft | Yahoo/AOL | other | unknown
   */
  receiver: string
  /**
   * Kept beside the verdict so a change to the MX signature table can be
   * re-applied without re-querying DNS.
   */
  mxHosts: string[]
  resolvedAt: Generated<Timestamp>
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
  /**
   * Null while the condition still holds.
   *
   * There was no such column, so no alert could ever close and the panel
   * accumulated 221 open rows from April onwards for conditions long since
   * fixed. An alert list that only grows is one nobody reads.
   */
  resolvedAt: Timestamp | null
  /**
   * `auto` when a reconciler observed the condition gone, or a user id when a
   * human closed it. Conflating the two hides whether the automation works.
   */
  resolvedBy: string | null
  createdAt: Generated<Timestamp>
  updatedAt: Timestamp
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
export type TlsRptFailure = {
  id: string
  reportRowId: string
  organizationId: string
  resultType: string
  sendingMtaIp: string | null
  receivingMxHostname: string | null
  receivingIp: string | null
  failedSessionCount: Generated<number>
  additionalInfo: string | null
  createdAt: Generated<Timestamp>
}
export type TlsRptReport = {
  id: string
  organizationId: string
  domainId: string | null
  orgName: string
  contactInfo: string | null
  reportId: string
  dateRangeBegin: Timestamp
  dateRangeEnd: Timestamp
  policyDomain: string
  /**
   * sts | tlsa | no-policy-found
   */
  policyType: string | null
  totalSuccessful: Generated<number>
  totalFailed: Generated<number>
  receivedAt: Timestamp
  ingestMailboxId: string | null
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
  alert_log: RblAlertLog
  api_key: ApiKey
  blacklist_events: BlacklistEvent
  blacklist_listing: BlacklistListing
  blacklist_status: BlacklistStatus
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
  dkim_key: DkimKey
  dmarc_report: DmarcReport
  dmarc_report_record: DmarcReportRecord
  dns_target: DnsTarget
  domain: Domain
  domain_health: DomainHealth
  domain_registration: DomainRegistration
  email: Email
  email_send_log: EmailSendLog
  email_thread: EmailThread
  example: Example
  inbound_email: InboundEmail
  inbox: Inbox
  inbox_daily_stats: InboxDailyStats
  inbox_issue: InboxIssue
  infrastructure_provider: InfrastructureProvider
  ingest_mailbox: IngestMailbox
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
  monitored_targets: MonitoredTarget
  notification: Notification
  organization: Organization
  provider_deliverability: ProviderDeliverability
  provisioning_job: ProvisioningJob
  recipient_domain: RecipientDomain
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
  tlsrpt_failure: TlsRptFailure
  tlsrpt_report: TlsRptReport
  unibox_folder: UniboxFolder
  unibox_saved_view: UniboxSavedView
  unsubscribe_entry: UnsubscribeEntry
  user: User
  verification: Verification
  warmup_stats: WarmupStats
}
