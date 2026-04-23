import { Selectable, Insertable, Updateable } from "kysely";
import {
  User,
  Example,
  Organization,
  Session,
  Account,
  Notification,
  Client,
  ClientDnsNamespace,
  ClientServerSequence,
  Integration,
  ApiKey,
  Log,
  EmailSendLog,
  ServerConnectionLog,
  BounceLog,
  Server,
  IpAddress,
  Domain,
  Inbox,
  IpReputation,
  DomainHealth,
  WarmupStats,
  ProviderDeliverability,
  DeliverabilitySignal,
  InfrastructureProvider,
  DnsTarget,
  ProvisioningJob,
  ReputationAlert,
  List,
  Lead,
  LeadActivity,
  BlockListEntry,
  UnsubscribeEntry,
  CsvImport,
  Campaign,
  Sequence,
  SequenceVariant,
  CampaignInbox,
  CampaignLead,
  Email,
  InboundEmail,
  EmailThread,
  ReplyDraft,
  Verification,
  UniboxFolder,
  UniboxSavedView,
  ThreadLabel,
  ThreadLabelAssignment,
  InboxDailyStats,
  InboxIssue,
} from "./generated/types";


export type DBUser = Selectable<User>;
export type UpdateDBUser = Updateable<User>;
export type InsertDBUser = Insertable<User>;

export type DBAccount = Selectable<Account>;
export type UpdateDBAccount = Updateable<Account>;
export type InsertDBAccount = Insertable<Account>;

export type DBSession = Selectable<Session>;
export type UpdateDBSession = Updateable<Session>;
export type InsertDBSession = Insertable<Session>;

export type DBOrganization = Selectable<Organization>;
export type InsertDBOrganization = Insertable<Organization>;
export type UpdateDBOrganization = Updateable<Organization>;

export type DBExample = Selectable<Example>;
export type UpdateDBExample = Updateable<Example>;
export type InsertDBExample = Insertable<Example>;

export type DBNotification = Selectable<Notification>;
export type UpdateDBNotification = Updateable<Notification>;
export type InsertDBNotification = Insertable<Notification>;
export type CreateNotificationInput = Omit<DBNotification, 'id' | 'createdAt' | 'updatedAt'>;

export type DBClient = Selectable<Client>;
export type InsertDBClient = Insertable<Client>;
export type UpdateDBClient = Updateable<Client>;

export type DBClientDnsNamespace = Selectable<ClientDnsNamespace>;
export type InsertDBClientDnsNamespace = Insertable<ClientDnsNamespace>;
export type UpdateDBClientDnsNamespace = Updateable<ClientDnsNamespace>;

export type DBClientServerSequence = Selectable<ClientServerSequence>;
export type InsertDBClientServerSequence = Insertable<ClientServerSequence>;
export type UpdateDBClientServerSequence = Updateable<ClientServerSequence>;

export type DBInfrastructureProvider = Selectable<InfrastructureProvider>;
export type InsertDBInfrastructureProvider = Insertable<InfrastructureProvider>;
export type UpdateDBInfrastructureProvider = Updateable<InfrastructureProvider>;

export type DBDnsTarget = Selectable<DnsTarget>;
export type InsertDBDnsTarget = Insertable<DnsTarget>;
export type UpdateDBDnsTarget = Updateable<DnsTarget>;

export type DBProvisioningJob = Selectable<ProvisioningJob>;
export type InsertDBProvisioningJob = Insertable<ProvisioningJob>;
export type UpdateDBProvisioningJob = Updateable<ProvisioningJob>;

// Integration types
export type DBIntegration = Selectable<Integration>;
export type InsertDBIntegration = Insertable<Integration>;
export type UpdateDBIntegration = Updateable<Integration>;

// ApiKey types
export type DBApiKey = Selectable<ApiKey>;
export type InsertDBApiKey = Insertable<ApiKey>;
export type UpdateDBApiKey = Updateable<ApiKey>;

// Log types
export type DBLog = Selectable<Log>;
export type InsertDBLog = Insertable<Log>;

export type DBEmailSendLog = Selectable<EmailSendLog>;
export type InsertDBEmailSendLog = Insertable<EmailSendLog>;

export type DBServerConnectionLog = Selectable<ServerConnectionLog>;
export type InsertDBServerConnectionLog = Insertable<ServerConnectionLog>;

export type DBBounceLog = Selectable<BounceLog>;
export type InsertDBBounceLog = Insertable<BounceLog>;

// SMTP Infrastructure types
export type DBServer = Selectable<Server>;
export type InsertDBServer = Insertable<Server>;
export type UpdateDBServer = Updateable<Server>;

export type DBIpAddress = Selectable<IpAddress>;
export type InsertDBIpAddress = Insertable<IpAddress>;
export type UpdateDBIpAddress = Updateable<IpAddress>;

export type DBDomain = Selectable<Domain>;
export type InsertDBDomain = Insertable<Domain>;
export type UpdateDBDomain = Updateable<Domain>;

export type DBInbox = Selectable<Inbox>;
export type InsertDBInbox = Insertable<Inbox>;
export type UpdateDBInbox = Updateable<Inbox>;

// Reputation types
export type DBIpReputation = Selectable<IpReputation>;
export type InsertDBIpReputation = Insertable<IpReputation>;

export type DBDomainHealth = Selectable<DomainHealth>;
export type InsertDBDomainHealth = Insertable<DomainHealth>;

export type DBWarmupStats = Selectable<WarmupStats>;
export type InsertDBWarmupStats = Insertable<WarmupStats>;

export type DBProviderDeliverability = Selectable<ProviderDeliverability>;
export type InsertDBProviderDeliverability = Insertable<ProviderDeliverability>;

export type DBDeliverabilitySignal = Selectable<DeliverabilitySignal>;
export type InsertDBDeliverabilitySignal = Insertable<DeliverabilitySignal>;

export type DBReputationAlert = Selectable<ReputationAlert>;
export type InsertDBReputationAlert = Insertable<ReputationAlert>;
export type UpdateDBReputationAlert = Updateable<ReputationAlert>;

export type DBPagination = {
  page: number;
  limit: number;
  offset: number;
};

// Lists & Leads types
export type DBList = Selectable<List>;
export type InsertDBList = Insertable<List>;
export type UpdateDBList = Updateable<List>;

export type DBLead = Selectable<Lead>;
export type InsertDBLead = Insertable<Lead>;
export type UpdateDBLead = Updateable<Lead>;

export type DBLeadActivity = Selectable<LeadActivity>;
export type InsertDBLeadActivity = Insertable<LeadActivity>;

export type DBBlockListEntry = Selectable<BlockListEntry>;
export type InsertDBBlockListEntry = Insertable<BlockListEntry>;

export type DBUnsubscribeEntry = Selectable<UnsubscribeEntry>;
export type InsertDBUnsubscribeEntry = Insertable<UnsubscribeEntry>;

export type DBCsvImport = Selectable<CsvImport>;
export type InsertDBCsvImport = Insertable<CsvImport>;
export type UpdateDBCsvImport = Updateable<CsvImport>;

// Lead status type
export type LeadStatus =
  | 'new'
  | 'contacted'
  | 'opened'
  | 'clicked'
  | 'replied'
  | 'bounced'
  | 'unsubscribed'
  | 'blocked';

// Lead activity types
export type LeadActivityType =
  | 'imported'
  | 'emailed'
  | 'opened'
  | 'clicked'
  | 'replied'
  | 'bounced'
  | 'unsubscribed'
  | 'status_changed';

// CSV Import status
export type CsvImportStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed';

// Block list entry type
export type BlockListEntryType = 'email' | 'domain';

// Campaign types
export type DBCampaign = Selectable<Campaign>;
export type InsertDBCampaign = Insertable<Campaign>;
export type UpdateDBCampaign = Updateable<Campaign>;

export type DBSequence = Selectable<Sequence>;
export type InsertDBSequence = Insertable<Sequence>;
export type UpdateDBSequence = Updateable<Sequence>;

export type DBSequenceVariant = Selectable<SequenceVariant>;
export type InsertDBSequenceVariant = Insertable<SequenceVariant>;
export type UpdateDBSequenceVariant = Updateable<SequenceVariant>;

export type DBCampaignInbox = Selectable<CampaignInbox>;
export type InsertDBCampaignInbox = Insertable<CampaignInbox>;

export type DBCampaignLead = Selectable<CampaignLead>;
export type InsertDBCampaignLead = Insertable<CampaignLead>;
export type UpdateDBCampaignLead = Updateable<CampaignLead>;

export type DBEmail = Selectable<Email>;
export type InsertDBEmail = Insertable<Email>;
export type UpdateDBEmail = Updateable<Email>;

// Campaign status type
export type CampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'active'
  | 'paused'
  | 'completed'
  | 'failed';

// Campaign lead status type
export type CampaignLeadStatus =
  | 'queued'
  | 'in_progress'
  | 'completed'
  | 'replied'
  | 'bounced'
  | 'unsubscribed'
  | 'paused';

// Email status type
export type EmailStatus =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'opened'
  | 'clicked'
  | 'replied'
  | 'bounced'
  | 'failed';

// Campaign schedule type
export interface CampaignSchedule {
  timezone: string;
  sendingDays: number[];
  sendingWindow: {
    start: string;
    end: string;
  };
  startDate?: string;
}

// Campaign settings type
export interface CampaignSettings {
  throttlePerInbox: number;
  dailyLimitPerInbox: number;
  totalDailyLimit?: number;
  trackOpens: boolean;
  trackClicks: boolean;
  stopOnReply: boolean;
  stopOnClick: boolean;
  useSmartDistribution: boolean;
  /** 'native' = send via SMTP INFRA workers; 'smartlead' = push to Smartlead API */
  sendingProvider?: 'native' | 'smartlead';
  /** Smartlead campaign ID — set after successfully pushing to Smartlead */
  smartleadCampaignId?: number;
  /** Client scope used for the Smartlead campaign API key; null/undefined means workspace */
  smartleadClientId?: string | null;
}

// Campaign stats type
export interface CampaignStats {
  totalLeads: number;
  queued: number;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
  unsubscribed: number;
  openRate: number;
  clickRate: number;
  replyRate: number;
  bounceRate: number;
}

// Sequence stats type
export interface SequenceStats {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
}

// Variant stats type (same as sequence stats)
export interface VariantStats extends SequenceStats {}

// Variant label type
export type VariantLabel = 'A' | 'B' | 'C';

// UniBox types
export type DBInboundEmail = Selectable<InboundEmail>;
export type InsertDBInboundEmail = Insertable<InboundEmail>;
export type UpdateDBInboundEmail = Updateable<InboundEmail>;

export type DBEmailThread = Selectable<EmailThread>;
export type InsertDBEmailThread = Insertable<EmailThread>;
export type UpdateDBEmailThread = Updateable<EmailThread>;

export type DBReplyDraft = Selectable<ReplyDraft>;
export type InsertDBReplyDraft = Insertable<ReplyDraft>;
export type UpdateDBReplyDraft = Updateable<ReplyDraft>;

// UniBox view type
export type UniboxView = 'all' | 'inbox' | 'replies' | 'sent' | 'starred' | 'archived' | 'important' | 'snoozed' | 'reminders' | 'scheduled' | 'untracked' | 'drafts';

// Email direction type
export type EmailDirection = 'inbound' | 'outbound';

// Reply classification type
export type ReplyClassification = 'positive' | 'negative' | 'neutral' | 'ooo';

// Reply draft status type
export type ReplyDraftStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed';

// Inbox issue type
export type InboxIssueType = 'connection_failed' | 'auth_error' | 'quota_exceeded' | 'blacklisted' | 'dns_issue';

// Inbox issue severity
export type InboxIssueSeverity = 'info' | 'warning' | 'error' | 'critical';

// Extended Campaign stats with unique metrics
export interface ExtendedCampaignStats extends CampaignStats {
  uniqueContacted: number;
  uniqueReplied: number;
  uniqueRepliedWithOOO: number;
  uniquePositiveReplies: number;
  oooCount: number;
  totalDealValue: number;
}

// Warmup configuration
export interface WarmupConfig {
  enabled: boolean;
  dailyLimit: number;
  totalWarmupPerDay: number;
  dailyRampUp: number;
  replyRatePercent: number;
  startDate?: string;
  currentDay?: number;
}

// Unibox filters for saved views
export interface UniboxFilters {
  campaignId?: string;
  inboxId?: string;
  dateRange?: {
    start: string;
    end: string;
  };
  hasReplied?: boolean;
  isUnread?: boolean;
  labelIds?: string[];
}

// Verification types
export type DBVerification = Selectable<Verification>;
export type InsertDBVerification = Insertable<Verification>;
export type UpdateDBVerification = Updateable<Verification>;

// UniboxFolder types
export type DBUniboxFolder = Selectable<UniboxFolder>;
export type InsertDBUniboxFolder = Insertable<UniboxFolder>;
export type UpdateDBUniboxFolder = Updateable<UniboxFolder>;

// UniboxSavedView types
export type DBUniboxSavedView = Selectable<UniboxSavedView>;
export type InsertDBUniboxSavedView = Insertable<UniboxSavedView>;
export type UpdateDBUniboxSavedView = Updateable<UniboxSavedView>;

// ThreadLabel types
export type DBThreadLabel = Selectable<ThreadLabel>;
export type InsertDBThreadLabel = Insertable<ThreadLabel>;
export type UpdateDBThreadLabel = Updateable<ThreadLabel>;

// ThreadLabelAssignment types
export type DBThreadLabelAssignment = Selectable<ThreadLabelAssignment>;
export type InsertDBThreadLabelAssignment = Insertable<ThreadLabelAssignment>;

// InboxDailyStats types
export type DBInboxDailyStats = Selectable<InboxDailyStats>;
export type InsertDBInboxDailyStats = Insertable<InboxDailyStats>;
export type UpdateDBInboxDailyStats = Updateable<InboxDailyStats>;

// InboxIssue types
export type DBInboxIssue = Selectable<InboxIssue>;
export type InsertDBInboxIssue = Insertable<InboxIssue>;
export type UpdateDBInboxIssue = Updateable<InboxIssue>;
