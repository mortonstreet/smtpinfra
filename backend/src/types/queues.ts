export enum QueueName {
  CAMPAIGN_SENDING = 'campaign-sending',
  REPUTATION = 'reputation',
  IMAP_SYNC = 'imap-sync',
  PROVISIONING = 'provisioning',
}

export enum CampaignEventType {
  PROCESS_CAMPAIGN = 'processCampaign',
  SEND_EMAIL = 'sendEmail',
}

export interface ProcessCampaignEvent {
  type: CampaignEventType.PROCESS_CAMPAIGN
  campaignId: string
  batchSize: number
}

export interface SendEmailEvent {
  type: CampaignEventType.SEND_EMAIL
  campaignId: string
  campaignLeadId: string
  sequenceId: string
  variantId: string
  inboxId: string
  leadId: string
  toAddress: string
  subject: string
  body: string
  trackOpens: boolean
  trackClicks: boolean
}

export type CampaignEvent = ProcessCampaignEvent | SendEmailEvent

// Reputation Events
export enum ReputationEventType {
  CHECK_ALL_BLACKLISTS = 'checkAllBlacklists',
  CHECK_IP_BLACKLIST = 'checkIpBlacklist',
  CHECK_DOMAIN_DNS = 'checkDomainDns',
  CHECK_ALL_DOMAIN_DNS = 'checkAllDomainDns',
  SYNC_DOMAIN_REGISTRATIONS = 'syncDomainRegistrations',
  INGEST_RBL_RESULTS = 'ingestRblResults',
  INGEST_DMARC_REPORTS = 'ingestDmarcReports',
  RECORD_DELIVERABILITY_SNAPSHOT = 'recordDeliverabilitySnapshot',
  SYNC_WARMUP_STATS = 'syncWarmupStats',
  SYNC_ALL_WARMUP_STATS = 'syncAllWarmupStats',
  SYNC_SMARTLEAD_MAILBOXES = 'syncSmartleadMailboxes',
  SYNC_ALL_SMARTLEAD_MAILBOXES = 'syncAllSmartleadMailboxes',
  REGISTER_SMARTLEAD_INBOXES = 'registerSmartleadInboxes',
  CALCULATE_REPUTATION_SCORES = 'calculateReputationScores',
  DAILY_RBL_REPUTATION_DIGEST = 'dailyRblReputationDigest',
}

export interface CheckAllBlacklistsEvent {
  type: ReputationEventType.CHECK_ALL_BLACKLISTS
  organizationId?: string // If specified, only check IPs for this org
}

export interface CheckIpBlacklistEvent {
  type: ReputationEventType.CHECK_IP_BLACKLIST
  ipAddressId: string
  organizationId: string
}

/**
 * Sweep every domain's DNS. Authentication records drift - a registrar edit,
 * a zone rebuild, an expired key - and nothing re-checked them, so a domain
 * could publish an unusable DKIM key indefinitely without anyone noticing.
 */
export interface CheckAllDomainDnsEvent {
  type: ReputationEventType.CHECK_ALL_DOMAIN_DNS
  organizationId?: string
}

/** Daily rollup so deliverability has a trend line, not just a live reading. */
export interface RecordDeliverabilitySnapshotEvent {
  type: ReputationEventType.RECORD_DELIVERABILITY_SNAPSHOT
  organizationId?: string
}

export interface CheckDomainDnsEvent {
  type: ReputationEventType.CHECK_DOMAIN_DNS
  domainId: string
  organizationId: string
}

export interface SyncWarmupStatsEvent {
  type: ReputationEventType.SYNC_WARMUP_STATS
  inboxId: string
  organizationId: string
  provider: 'instantly' | 'smartlead'
}

export interface SyncAllWarmupStatsEvent {
  type: ReputationEventType.SYNC_ALL_WARMUP_STATS
}

export interface SyncSmartleadMailboxesEvent {
  type: ReputationEventType.SYNC_SMARTLEAD_MAILBOXES
  organizationId: string
  clientId?: string | null
  source: 'auto' | 'manual'
  runId: string
}

export interface SyncAllSmartleadMailboxesEvent {
  type: ReputationEventType.SYNC_ALL_SMARTLEAD_MAILBOXES
  organizationId?: string
  source: 'auto' | 'manual'
  runId?: string
}

export interface RegisterSmartleadInboxesEvent {
  type: ReputationEventType.REGISTER_SMARTLEAD_INBOXES
  organizationId: string
  inboxIds: string[]
  totalWarmupPerDay: number
  dailyRampUp: number
  replyRatePercent: number
  runId: string
}

export interface CalculateReputationScoresEvent {
  type: ReputationEventType.CALCULATE_REPUTATION_SCORES
  organizationId?: string
}

export interface DailyRblReputationDigestEvent {
  type: ReputationEventType.DAILY_RBL_REPUTATION_DIGEST
  organizationId?: string
}

/**
 * Pull registrar expiry/renewal state for every domain in an account.
 *
 * `organizationId` omitted means every organization that has a registrar
 * configured — which is what the nightly sweep passes.
 */
export interface SyncDomainRegistrationsEvent {
  type: ReputationEventType.SYNC_DOMAIN_REGISTRATIONS
  organizationId?: string
}

/**
 * Pull the Python monitor's zone results into listings, alerts and IP status.
 *
 * Separate from `CHECK_ALL_BLACKLISTS`, which runs the five-zone Node checker.
 * This one reads what the 47-zone Python scanner already wrote.
 */
export interface IngestRblResultsEvent {
  type: ReputationEventType.INGEST_RBL_RESULTS
  organizationId?: string
}

/**
 * Poll the `dmarc_rua` role mailboxes and ingest the aggregate and TLS reports
 * receivers have been sending into them.
 *
 * Every authenticated domain published `rua=mailto:dmarc@<domain>` months
 * before anything existed to read it, so the reports were arriving and being
 * discarded. They are the only external evidence of who sends as our domains.
 */
export interface IngestDmarcReportsEvent {
  type: ReputationEventType.INGEST_DMARC_REPORTS
  organizationId?: string
}

export type ReputationEvent =
  | IngestDmarcReportsEvent
  | CheckAllBlacklistsEvent
  | CheckIpBlacklistEvent
  | CheckDomainDnsEvent
  | CheckAllDomainDnsEvent
  | RecordDeliverabilitySnapshotEvent
  | SyncWarmupStatsEvent
  | SyncAllWarmupStatsEvent
  | SyncSmartleadMailboxesEvent
  | SyncAllSmartleadMailboxesEvent
  | RegisterSmartleadInboxesEvent
  | CalculateReputationScoresEvent
  | DailyRblReputationDigestEvent
  | SyncDomainRegistrationsEvent
  | IngestRblResultsEvent

// IMAP Sync Events
export enum ImapSyncEventType {
  SYNC_INBOX = 'syncInbox',
  SYNC_ALL_INBOXES = 'syncAllInboxes',
}

export interface SyncInboxEvent {
  type: ImapSyncEventType.SYNC_INBOX
  inboxId: string
  organizationId: string
}

export interface SyncAllInboxesEvent {
  type: ImapSyncEventType.SYNC_ALL_INBOXES
  organizationId?: string // If specified, only sync inboxes for this org
}

export type ImapSyncEvent = SyncInboxEvent | SyncAllInboxesEvent

// Provisioning Events
export enum ProvisioningEventType {
  PROVISION_CONTABO_MAIL_SERVER = 'provisionContaboMailServer',
}

export interface ProvisionContaboMailServerEvent {
  type: ProvisioningEventType.PROVISION_CONTABO_MAIL_SERVER
  organizationId: string
  jobId: string
}

export type ProvisioningEvent = ProvisionContaboMailServerEvent
