-- CreateTable
CREATE TABLE "client" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "smartleadApiKey" TEXT,
    "smartleadIsActive" BOOLEAN NOT NULL DEFAULT true,
    "smartleadLastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "server" ADD COLUMN "clientId" TEXT;

-- AlterTable
ALTER TABLE "domain" ADD COLUMN "clientId" TEXT;

-- AlterTable
ALTER TABLE "inbox" ADD COLUMN "clientId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "client_organizationId_slug_key" ON "client"("organizationId", "slug");

-- CreateIndex
CREATE INDEX "client_organizationId_idx" ON "client"("organizationId");

-- CreateIndex
CREATE INDEX "server_clientId_idx" ON "server"("clientId");

-- CreateIndex
CREATE INDEX "domain_clientId_idx" ON "domain"("clientId");

-- CreateIndex
CREATE INDEX "inbox_clientId_idx" ON "inbox"("clientId");

-- AddForeignKey
ALTER TABLE "client" ADD CONSTRAINT "client_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server" ADD CONSTRAINT "server_clientId_fkey"
FOREIGN KEY ("clientId") REFERENCES "client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "domain" ADD CONSTRAINT "domain_clientId_fkey"
FOREIGN KEY ("clientId") REFERENCES "client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbox" ADD CONSTRAINT "inbox_clientId_fkey"
FOREIGN KEY ("clientId") REFERENCES "client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
