ALTER TABLE "client"
  ADD COLUMN "primaryDomain" TEXT,
  ADD COLUMN "privacyPolicyUrl" TEXT,
  ADD COLUMN "whoisStatus" TEXT NOT NULL DEFAULT 'unknown';
