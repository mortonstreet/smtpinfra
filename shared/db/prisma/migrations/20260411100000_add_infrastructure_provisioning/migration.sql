-- CreateTable
CREATE TABLE "infrastructure_provider" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "encryptedApiKey" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "infrastructure_provider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dns_target" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 22,
    "publicIp" TEXT,
    "encryptedApiKey" TEXT,
    "nameserverHost" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dns_target_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_dns_namespace" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "baseDomain" TEXT NOT NULL,
    "nameservers" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_dns_namespace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provisioning_job" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT,
    "serverId" TEXT,
    "infrastructureProviderId" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "currentStep" TEXT,
    "input" JSONB NOT NULL DEFAULT '{}',
    "result" JSONB NOT NULL DEFAULT '{}',
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provisioning_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deliverability_signal" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT,
    "serverId" TEXT,
    "domainId" TEXT,
    "inboxId" TEXT,
    "source" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "dimensions" JSONB NOT NULL DEFAULT '{}',
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deliverability_signal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "infrastructure_provider_organizationId_provider_name_key" ON "infrastructure_provider"("organizationId", "provider", "name");
CREATE INDEX "infrastructure_provider_organizationId_idx" ON "infrastructure_provider"("organizationId");
CREATE INDEX "infrastructure_provider_provider_idx" ON "infrastructure_provider"("provider");

-- CreateIndex
CREATE UNIQUE INDEX "dns_target_organizationId_name_key" ON "dns_target"("organizationId", "name");
CREATE INDEX "dns_target_organizationId_idx" ON "dns_target"("organizationId");
CREATE INDEX "dns_target_isActive_idx" ON "dns_target"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "client_dns_namespace_clientId_key" ON "client_dns_namespace"("clientId");
CREATE INDEX "client_dns_namespace_organizationId_idx" ON "client_dns_namespace"("organizationId");
CREATE INDEX "client_dns_namespace_clientId_idx" ON "client_dns_namespace"("clientId");

-- CreateIndex
CREATE INDEX "provisioning_job_organizationId_idx" ON "provisioning_job"("organizationId");
CREATE INDEX "provisioning_job_clientId_idx" ON "provisioning_job"("clientId");
CREATE INDEX "provisioning_job_serverId_idx" ON "provisioning_job"("serverId");
CREATE INDEX "provisioning_job_status_idx" ON "provisioning_job"("status");

-- CreateIndex
CREATE INDEX "deliverability_signal_organizationId_idx" ON "deliverability_signal"("organizationId");
CREATE INDEX "deliverability_signal_clientId_idx" ON "deliverability_signal"("clientId");
CREATE INDEX "deliverability_signal_serverId_idx" ON "deliverability_signal"("serverId");
CREATE INDEX "deliverability_signal_domainId_idx" ON "deliverability_signal"("domainId");
CREATE INDEX "deliverability_signal_inboxId_idx" ON "deliverability_signal"("inboxId");
CREATE INDEX "deliverability_signal_source_metric_idx" ON "deliverability_signal"("source", "metric");
CREATE INDEX "deliverability_signal_occurredAt_idx" ON "deliverability_signal"("occurredAt");

-- AddForeignKey
ALTER TABLE "infrastructure_provider" ADD CONSTRAINT "infrastructure_provider_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dns_target" ADD CONSTRAINT "dns_target_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_dns_namespace" ADD CONSTRAINT "client_dns_namespace_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_dns_namespace" ADD CONSTRAINT "client_dns_namespace_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "provisioning_job" ADD CONSTRAINT "provisioning_job_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "provisioning_job" ADD CONSTRAINT "provisioning_job_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "provisioning_job" ADD CONSTRAINT "provisioning_job_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "server"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "provisioning_job" ADD CONSTRAINT "provisioning_job_infrastructureProviderId_fkey" FOREIGN KEY ("infrastructureProviderId") REFERENCES "infrastructure_provider"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "deliverability_signal" ADD CONSTRAINT "deliverability_signal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "deliverability_signal" ADD CONSTRAINT "deliverability_signal_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "deliverability_signal" ADD CONSTRAINT "deliverability_signal_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "server"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "deliverability_signal" ADD CONSTRAINT "deliverability_signal_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "deliverability_signal" ADD CONSTRAINT "deliverability_signal_inboxId_fkey" FOREIGN KEY ("inboxId") REFERENCES "inbox"("id") ON DELETE SET NULL ON UPDATE CASCADE;
