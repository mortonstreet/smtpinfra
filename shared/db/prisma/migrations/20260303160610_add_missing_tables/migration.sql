-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "settings" JSONB;

-- CreateTable
CREATE TABLE "integration" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "apiKey" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_key" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "keyPrefix" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "log" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_send_log" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "inboxId" TEXT,
    "campaignId" TEXT,
    "toEmail" TEXT NOT NULL,
    "subject" TEXT,
    "status" TEXT NOT NULL,
    "provider" TEXT,
    "messageId" TEXT,
    "errorMessage" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_send_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_connection_log" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "serverId" TEXT,
    "connectionType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "responseTime" INTEGER,
    "errorMessage" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "server_connection_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bounce_log" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "inboxId" TEXT,
    "emailSendLogId" TEXT,
    "bounceType" TEXT NOT NULL,
    "bounceCode" TEXT,
    "bounceMessage" TEXT,
    "recipientEmail" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bounce_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "provider" TEXT,
    "status" TEXT NOT NULL DEFAULT 'disconnected',
    "smtpConfig" JSONB NOT NULL,
    "imapConfig" JSONB,
    "lastCheckedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "server_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ip_address" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'primary',
    "status" TEXT NOT NULL DEFAULT 'active',
    "reputationScore" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ip_address_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "domain" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dnsRecords" JSONB NOT NULL,
    "dnsStatus" JSONB NOT NULL DEFAULT '{}',
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "domain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "smtpCredentials" JSONB NOT NULL,
    "imapCredentials" JSONB,
    "status" TEXT NOT NULL DEFAULT 'active',
    "warmupConfig" JSONB,
    "sendingLimits" JSONB NOT NULL,
    "stats" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ip_reputation" (
    "id" TEXT NOT NULL,
    "ipAddressId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "blacklistStatus" JSONB NOT NULL DEFAULT '[]',
    "metrics" JSONB NOT NULL DEFAULT '{}',
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ip_reputation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "domain_health" (
    "id" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,
    "authStatus" JSONB NOT NULL,
    "metrics" JSONB NOT NULL DEFAULT '{}',
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "domain_health_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warmup_stats" (
    "id" TEXT NOT NULL,
    "inboxId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "inbox" INTEGER NOT NULL DEFAULT 0,
    "spam" INTEGER NOT NULL DEFAULT 0,
    "replies" INTEGER NOT NULL DEFAULT 0,
    "inboxRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "warmup_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_deliverability" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "delivered" INTEGER NOT NULL DEFAULT 0,
    "bounced" INTEGER NOT NULL DEFAULT 0,
    "opened" INTEGER NOT NULL DEFAULT 0,
    "deliveryRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provider_deliverability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reputation_alert" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "acknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reputation_alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "list" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "leadCount" INTEGER NOT NULL DEFAULT 0,
    "importedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "list_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "firstName" TEXT,
    "lastName" TEXT,
    "company" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "location" TEXT,
    "customFields" JSONB NOT NULL DEFAULT '{}',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'new',
    "source" TEXT,
    "dealValue" DECIMAL(12,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_activity" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "campaignId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "block_list_entry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "reason" TEXT,
    "addedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "block_list_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unsubscribe_entry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "campaignId" TEXT,
    "reason" TEXT,
    "unsubscribedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "unsubscribe_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "csv_import" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "processedRows" INTEGER NOT NULL DEFAULT 0,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "columnMapping" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "errors" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "csv_import_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbound_email" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "inboxId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "fromAddress" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "bodyPreview" TEXT NOT NULL,
    "bodyHtml" TEXT,
    "bodyText" TEXT NOT NULL,
    "messageId" TEXT,
    "inReplyTo" TEXT,
    "campaignId" TEXT,
    "leadId" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "isStarred" BOOLEAN NOT NULL DEFAULT false,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbound_email_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_thread" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactName" TEXT,
    "lastEmailAt" TIMESTAMP(3) NOT NULL,
    "emailCount" INTEGER NOT NULL DEFAULT 0,
    "unreadCount" INTEGER NOT NULL DEFAULT 0,
    "isStarred" BOOLEAN NOT NULL DEFAULT false,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "isImportant" BOOLEAN NOT NULL DEFAULT false,
    "isSnoozed" BOOLEAN NOT NULL DEFAULT false,
    "snoozeUntil" TIMESTAMP(3),
    "reminderAt" TIMESTAMP(3),
    "reminderNote" TEXT,
    "isTracked" BOOLEAN NOT NULL DEFAULT true,
    "folderId" TEXT,
    "leadId" TEXT,
    "campaignIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_thread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reply_draft" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "inboxId" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "inReplyTo" TEXT,
    "ccAddresses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "bccAddresses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scheduledAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "sentAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reply_draft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "schedule" JSONB NOT NULL DEFAULT '{}',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "stats" JSONB NOT NULL DEFAULT '{}',
    "listId" TEXT,
    "startedAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sequence" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "stepNumber" INTEGER NOT NULL,
    "delayDays" INTEGER NOT NULL DEFAULT 0,
    "delayHours" INTEGER NOT NULL DEFAULT 0,
    "stats" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sequence_variant" (
    "id" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 100,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "stats" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sequence_variant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_inbox" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "inboxId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_inbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_lead" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "currentStep" INTEGER NOT NULL DEFAULT 0,
    "nextSendAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campaign_lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "inboxId" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "messageId" TEXT,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3),
    "clickedAt" TIMESTAMP(3),
    "repliedAt" TIMESTAMP(3),
    "bouncedAt" TIMESTAMP(3),
    "bounceType" TEXT,
    "replyClassification" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unibox_folder" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT,
    "color" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "unibox_folder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unibox_saved_view" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isShared" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "unibox_saved_view_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thread_label" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#6366f1',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "thread_label_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "thread_label_assignment" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "labelId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "thread_label_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_daily_stats" (
    "id" TEXT NOT NULL,
    "inboxId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "warmupSent" INTEGER NOT NULL DEFAULT 0,
    "campaignSent" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "openedCount" INTEGER NOT NULL DEFAULT 0,
    "repliedCount" INTEGER NOT NULL DEFAULT 0,
    "bouncedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_daily_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbox_issue" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "inboxId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'warning',
    "message" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbox_issue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "integration_organizationId_idx" ON "integration"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "integration_organizationId_provider_key" ON "integration"("organizationId", "provider");

-- CreateIndex
CREATE INDEX "api_key_organizationId_idx" ON "api_key"("organizationId");

-- CreateIndex
CREATE INDEX "api_key_keyPrefix_idx" ON "api_key"("keyPrefix");

-- CreateIndex
CREATE INDEX "log_organizationId_idx" ON "log"("organizationId");

-- CreateIndex
CREATE INDEX "log_level_idx" ON "log"("level");

-- CreateIndex
CREATE INDEX "log_category_idx" ON "log"("category");

-- CreateIndex
CREATE INDEX "log_createdAt_idx" ON "log"("createdAt");

-- CreateIndex
CREATE INDEX "email_send_log_organizationId_idx" ON "email_send_log"("organizationId");

-- CreateIndex
CREATE INDEX "email_send_log_inboxId_idx" ON "email_send_log"("inboxId");

-- CreateIndex
CREATE INDEX "email_send_log_campaignId_idx" ON "email_send_log"("campaignId");

-- CreateIndex
CREATE INDEX "email_send_log_status_idx" ON "email_send_log"("status");

-- CreateIndex
CREATE INDEX "email_send_log_provider_idx" ON "email_send_log"("provider");

-- CreateIndex
CREATE INDEX "email_send_log_sentAt_idx" ON "email_send_log"("sentAt");

-- CreateIndex
CREATE INDEX "server_connection_log_organizationId_idx" ON "server_connection_log"("organizationId");

-- CreateIndex
CREATE INDEX "server_connection_log_serverId_idx" ON "server_connection_log"("serverId");

-- CreateIndex
CREATE INDEX "server_connection_log_status_idx" ON "server_connection_log"("status");

-- CreateIndex
CREATE INDEX "server_connection_log_createdAt_idx" ON "server_connection_log"("createdAt");

-- CreateIndex
CREATE INDEX "bounce_log_organizationId_idx" ON "bounce_log"("organizationId");

-- CreateIndex
CREATE INDEX "bounce_log_inboxId_idx" ON "bounce_log"("inboxId");

-- CreateIndex
CREATE INDEX "bounce_log_bounceType_idx" ON "bounce_log"("bounceType");

-- CreateIndex
CREATE INDEX "bounce_log_createdAt_idx" ON "bounce_log"("createdAt");

-- CreateIndex
CREATE INDEX "server_organizationId_idx" ON "server"("organizationId");

-- CreateIndex
CREATE INDEX "server_status_idx" ON "server"("status");

-- CreateIndex
CREATE INDEX "ip_address_organizationId_idx" ON "ip_address"("organizationId");

-- CreateIndex
CREATE INDEX "ip_address_serverId_idx" ON "ip_address"("serverId");

-- CreateIndex
CREATE UNIQUE INDEX "ip_address_organizationId_address_key" ON "ip_address"("organizationId", "address");

-- CreateIndex
CREATE INDEX "domain_organizationId_idx" ON "domain"("organizationId");

-- CreateIndex
CREATE INDEX "domain_serverId_idx" ON "domain"("serverId");

-- CreateIndex
CREATE UNIQUE INDEX "domain_organizationId_name_key" ON "domain"("organizationId", "name");

-- CreateIndex
CREATE INDEX "inbox_organizationId_idx" ON "inbox"("organizationId");

-- CreateIndex
CREATE INDEX "inbox_serverId_idx" ON "inbox"("serverId");

-- CreateIndex
CREATE INDEX "inbox_domainId_idx" ON "inbox"("domainId");

-- CreateIndex
CREATE INDEX "inbox_status_idx" ON "inbox"("status");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_organizationId_email_key" ON "inbox"("organizationId", "email");

-- CreateIndex
CREATE INDEX "ip_reputation_ipAddressId_idx" ON "ip_reputation"("ipAddressId");

-- CreateIndex
CREATE INDEX "ip_reputation_checkedAt_idx" ON "ip_reputation"("checkedAt");

-- CreateIndex
CREATE INDEX "domain_health_domainId_idx" ON "domain_health"("domainId");

-- CreateIndex
CREATE INDEX "domain_health_checkedAt_idx" ON "domain_health"("checkedAt");

-- CreateIndex
CREATE INDEX "warmup_stats_inboxId_idx" ON "warmup_stats"("inboxId");

-- CreateIndex
CREATE INDEX "warmup_stats_date_idx" ON "warmup_stats"("date");

-- CreateIndex
CREATE UNIQUE INDEX "warmup_stats_inboxId_date_key" ON "warmup_stats"("inboxId", "date");

-- CreateIndex
CREATE INDEX "provider_deliverability_organizationId_idx" ON "provider_deliverability"("organizationId");

-- CreateIndex
CREATE INDEX "provider_deliverability_date_idx" ON "provider_deliverability"("date");

-- CreateIndex
CREATE UNIQUE INDEX "provider_deliverability_organizationId_provider_date_key" ON "provider_deliverability"("organizationId", "provider", "date");

-- CreateIndex
CREATE INDEX "reputation_alert_organizationId_idx" ON "reputation_alert"("organizationId");

-- CreateIndex
CREATE INDEX "reputation_alert_resourceType_resourceId_idx" ON "reputation_alert"("resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "reputation_alert_severity_idx" ON "reputation_alert"("severity");

-- CreateIndex
CREATE INDEX "reputation_alert_acknowledgedAt_idx" ON "reputation_alert"("acknowledgedAt");

-- CreateIndex
CREATE INDEX "list_organizationId_idx" ON "list"("organizationId");

-- CreateIndex
CREATE INDEX "lead_organizationId_idx" ON "lead"("organizationId");

-- CreateIndex
CREATE INDEX "lead_listId_idx" ON "lead"("listId");

-- CreateIndex
CREATE INDEX "lead_email_idx" ON "lead"("email");

-- CreateIndex
CREATE INDEX "lead_status_idx" ON "lead"("status");

-- CreateIndex
CREATE UNIQUE INDEX "lead_organizationId_listId_email_key" ON "lead"("organizationId", "listId", "email");

-- CreateIndex
CREATE INDEX "lead_activity_leadId_idx" ON "lead_activity"("leadId");

-- CreateIndex
CREATE INDEX "lead_activity_type_idx" ON "lead_activity"("type");

-- CreateIndex
CREATE INDEX "lead_activity_createdAt_idx" ON "lead_activity"("createdAt");

-- CreateIndex
CREATE INDEX "block_list_entry_organizationId_idx" ON "block_list_entry"("organizationId");

-- CreateIndex
CREATE INDEX "block_list_entry_value_idx" ON "block_list_entry"("value");

-- CreateIndex
CREATE UNIQUE INDEX "block_list_entry_organizationId_type_value_key" ON "block_list_entry"("organizationId", "type", "value");

-- CreateIndex
CREATE INDEX "unsubscribe_entry_organizationId_idx" ON "unsubscribe_entry"("organizationId");

-- CreateIndex
CREATE INDEX "unsubscribe_entry_email_idx" ON "unsubscribe_entry"("email");

-- CreateIndex
CREATE UNIQUE INDEX "unsubscribe_entry_organizationId_email_key" ON "unsubscribe_entry"("organizationId", "email");

-- CreateIndex
CREATE INDEX "csv_import_organizationId_idx" ON "csv_import"("organizationId");

-- CreateIndex
CREATE INDEX "csv_import_listId_idx" ON "csv_import"("listId");

-- CreateIndex
CREATE INDEX "csv_import_status_idx" ON "csv_import"("status");

-- CreateIndex
CREATE INDEX "inbound_email_organizationId_idx" ON "inbound_email"("organizationId");

-- CreateIndex
CREATE INDEX "inbound_email_inboxId_idx" ON "inbound_email"("inboxId");

-- CreateIndex
CREATE INDEX "inbound_email_threadId_idx" ON "inbound_email"("threadId");

-- CreateIndex
CREATE INDEX "inbound_email_fromAddress_idx" ON "inbound_email"("fromAddress");

-- CreateIndex
CREATE INDEX "inbound_email_campaignId_idx" ON "inbound_email"("campaignId");

-- CreateIndex
CREATE INDEX "inbound_email_leadId_idx" ON "inbound_email"("leadId");

-- CreateIndex
CREATE INDEX "inbound_email_isRead_idx" ON "inbound_email"("isRead");

-- CreateIndex
CREATE INDEX "inbound_email_isArchived_idx" ON "inbound_email"("isArchived");

-- CreateIndex
CREATE INDEX "inbound_email_receivedAt_idx" ON "inbound_email"("receivedAt");

-- CreateIndex
CREATE INDEX "email_thread_organizationId_idx" ON "email_thread"("organizationId");

-- CreateIndex
CREATE INDEX "email_thread_leadId_idx" ON "email_thread"("leadId");

-- CreateIndex
CREATE INDEX "email_thread_lastEmailAt_idx" ON "email_thread"("lastEmailAt");

-- CreateIndex
CREATE INDEX "email_thread_isArchived_idx" ON "email_thread"("isArchived");

-- CreateIndex
CREATE INDEX "email_thread_isSnoozed_idx" ON "email_thread"("isSnoozed");

-- CreateIndex
CREATE INDEX "email_thread_snoozeUntil_idx" ON "email_thread"("snoozeUntil");

-- CreateIndex
CREATE INDEX "email_thread_reminderAt_idx" ON "email_thread"("reminderAt");

-- CreateIndex
CREATE INDEX "email_thread_folderId_idx" ON "email_thread"("folderId");

-- CreateIndex
CREATE UNIQUE INDEX "email_thread_organizationId_contactEmail_key" ON "email_thread"("organizationId", "contactEmail");

-- CreateIndex
CREATE INDEX "reply_draft_organizationId_idx" ON "reply_draft"("organizationId");

-- CreateIndex
CREATE INDEX "reply_draft_threadId_idx" ON "reply_draft"("threadId");

-- CreateIndex
CREATE INDEX "reply_draft_status_idx" ON "reply_draft"("status");

-- CreateIndex
CREATE INDEX "reply_draft_scheduledAt_idx" ON "reply_draft"("scheduledAt");

-- CreateIndex
CREATE INDEX "campaign_organizationId_idx" ON "campaign"("organizationId");

-- CreateIndex
CREATE INDEX "campaign_status_idx" ON "campaign"("status");

-- CreateIndex
CREATE INDEX "campaign_listId_idx" ON "campaign"("listId");

-- CreateIndex
CREATE INDEX "sequence_campaignId_idx" ON "sequence"("campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "sequence_campaignId_stepNumber_key" ON "sequence"("campaignId", "stepNumber");

-- CreateIndex
CREATE INDEX "sequence_variant_sequenceId_idx" ON "sequence_variant"("sequenceId");

-- CreateIndex
CREATE INDEX "campaign_inbox_campaignId_idx" ON "campaign_inbox"("campaignId");

-- CreateIndex
CREATE INDEX "campaign_inbox_inboxId_idx" ON "campaign_inbox"("inboxId");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_inbox_campaignId_inboxId_key" ON "campaign_inbox"("campaignId", "inboxId");

-- CreateIndex
CREATE INDEX "campaign_lead_campaignId_idx" ON "campaign_lead"("campaignId");

-- CreateIndex
CREATE INDEX "campaign_lead_leadId_idx" ON "campaign_lead"("leadId");

-- CreateIndex
CREATE INDEX "campaign_lead_status_idx" ON "campaign_lead"("status");

-- CreateIndex
CREATE INDEX "campaign_lead_nextSendAt_idx" ON "campaign_lead"("nextSendAt");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_lead_campaignId_leadId_key" ON "campaign_lead"("campaignId", "leadId");

-- CreateIndex
CREATE INDEX "email_organizationId_idx" ON "email"("organizationId");

-- CreateIndex
CREATE INDEX "email_campaignId_idx" ON "email"("campaignId");

-- CreateIndex
CREATE INDEX "email_sequenceId_idx" ON "email"("sequenceId");

-- CreateIndex
CREATE INDEX "email_leadId_idx" ON "email"("leadId");

-- CreateIndex
CREATE INDEX "email_inboxId_idx" ON "email"("inboxId");

-- CreateIndex
CREATE INDEX "email_status_idx" ON "email"("status");

-- CreateIndex
CREATE INDEX "email_sentAt_idx" ON "email"("sentAt");

-- CreateIndex
CREATE INDEX "email_replyClassification_idx" ON "email"("replyClassification");

-- CreateIndex
CREATE INDEX "unibox_folder_organizationId_idx" ON "unibox_folder"("organizationId");

-- CreateIndex
CREATE INDEX "unibox_folder_sortOrder_idx" ON "unibox_folder"("sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "unibox_folder_organizationId_name_key" ON "unibox_folder"("organizationId", "name");

-- CreateIndex
CREATE INDEX "unibox_saved_view_organizationId_idx" ON "unibox_saved_view"("organizationId");

-- CreateIndex
CREATE INDEX "unibox_saved_view_userId_idx" ON "unibox_saved_view"("userId");

-- CreateIndex
CREATE INDEX "thread_label_organizationId_idx" ON "thread_label"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "thread_label_organizationId_name_key" ON "thread_label"("organizationId", "name");

-- CreateIndex
CREATE INDEX "thread_label_assignment_threadId_idx" ON "thread_label_assignment"("threadId");

-- CreateIndex
CREATE INDEX "thread_label_assignment_labelId_idx" ON "thread_label_assignment"("labelId");

-- CreateIndex
CREATE UNIQUE INDEX "thread_label_assignment_threadId_labelId_key" ON "thread_label_assignment"("threadId", "labelId");

-- CreateIndex
CREATE INDEX "inbox_daily_stats_inboxId_idx" ON "inbox_daily_stats"("inboxId");

-- CreateIndex
CREATE INDEX "inbox_daily_stats_date_idx" ON "inbox_daily_stats"("date");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_daily_stats_inboxId_date_key" ON "inbox_daily_stats"("inboxId", "date");

-- CreateIndex
CREATE INDEX "inbox_issue_organizationId_idx" ON "inbox_issue"("organizationId");

-- CreateIndex
CREATE INDEX "inbox_issue_inboxId_idx" ON "inbox_issue"("inboxId");

-- CreateIndex
CREATE INDEX "inbox_issue_type_idx" ON "inbox_issue"("type");

-- CreateIndex
CREATE INDEX "inbox_issue_severity_idx" ON "inbox_issue"("severity");

-- CreateIndex
CREATE INDEX "inbox_issue_resolvedAt_idx" ON "inbox_issue"("resolvedAt");

-- AddForeignKey
ALTER TABLE "integration" ADD CONSTRAINT "integration_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "log" ADD CONSTRAINT "log_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_send_log" ADD CONSTRAINT "email_send_log_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server_connection_log" ADD CONSTRAINT "server_connection_log_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bounce_log" ADD CONSTRAINT "bounce_log_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server" ADD CONSTRAINT "server_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ip_address" ADD CONSTRAINT "ip_address_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ip_address" ADD CONSTRAINT "ip_address_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "server"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "domain" ADD CONSTRAINT "domain_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "domain" ADD CONSTRAINT "domain_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "server"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox" ADD CONSTRAINT "inbox_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox" ADD CONSTRAINT "inbox_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "server"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox" ADD CONSTRAINT "inbox_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ip_reputation" ADD CONSTRAINT "ip_reputation_ipAddressId_fkey" FOREIGN KEY ("ipAddressId") REFERENCES "ip_address"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "domain_health" ADD CONSTRAINT "domain_health_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warmup_stats" ADD CONSTRAINT "warmup_stats_inboxId_fkey" FOREIGN KEY ("inboxId") REFERENCES "inbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_deliverability" ADD CONSTRAINT "provider_deliverability_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reputation_alert" ADD CONSTRAINT "reputation_alert_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "list" ADD CONSTRAINT "list_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead" ADD CONSTRAINT "lead_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead" ADD CONSTRAINT "lead_listId_fkey" FOREIGN KEY ("listId") REFERENCES "list"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activity" ADD CONSTRAINT "lead_activity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "block_list_entry" ADD CONSTRAINT "block_list_entry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unsubscribe_entry" ADD CONSTRAINT "unsubscribe_entry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "csv_import" ADD CONSTRAINT "csv_import_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "csv_import" ADD CONSTRAINT "csv_import_listId_fkey" FOREIGN KEY ("listId") REFERENCES "list"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_email" ADD CONSTRAINT "inbound_email_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_email" ADD CONSTRAINT "inbound_email_inboxId_fkey" FOREIGN KEY ("inboxId") REFERENCES "inbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_email" ADD CONSTRAINT "inbound_email_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "email_thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_thread" ADD CONSTRAINT "email_thread_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_thread" ADD CONSTRAINT "email_thread_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "unibox_folder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_draft" ADD CONSTRAINT "reply_draft_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_draft" ADD CONSTRAINT "reply_draft_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "email_thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reply_draft" ADD CONSTRAINT "reply_draft_inboxId_fkey" FOREIGN KEY ("inboxId") REFERENCES "inbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_listId_fkey" FOREIGN KEY ("listId") REFERENCES "list"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sequence" ADD CONSTRAINT "sequence_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sequence_variant" ADD CONSTRAINT "sequence_variant_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "sequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_inbox" ADD CONSTRAINT "campaign_inbox_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_inbox" ADD CONSTRAINT "campaign_inbox_inboxId_fkey" FOREIGN KEY ("inboxId") REFERENCES "inbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_lead" ADD CONSTRAINT "campaign_lead_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_lead" ADD CONSTRAINT "campaign_lead_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email" ADD CONSTRAINT "email_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email" ADD CONSTRAINT "email_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email" ADD CONSTRAINT "email_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "sequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email" ADD CONSTRAINT "email_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "sequence_variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email" ADD CONSTRAINT "email_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email" ADD CONSTRAINT "email_inboxId_fkey" FOREIGN KEY ("inboxId") REFERENCES "inbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unibox_folder" ADD CONSTRAINT "unibox_folder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unibox_saved_view" ADD CONSTRAINT "unibox_saved_view_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_label" ADD CONSTRAINT "thread_label_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_label_assignment" ADD CONSTRAINT "thread_label_assignment_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "email_thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "thread_label_assignment" ADD CONSTRAINT "thread_label_assignment_labelId_fkey" FOREIGN KEY ("labelId") REFERENCES "thread_label"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_daily_stats" ADD CONSTRAINT "inbox_daily_stats_inboxId_fkey" FOREIGN KEY ("inboxId") REFERENCES "inbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_issue" ADD CONSTRAINT "inbox_issue_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox_issue" ADD CONSTRAINT "inbox_issue_inboxId_fkey" FOREIGN KEY ("inboxId") REFERENCES "inbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;
