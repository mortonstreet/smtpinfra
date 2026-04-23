CREATE TABLE "client_server_sequence" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "nextIteration" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "client_server_sequence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "client_server_sequence_organizationId_clientId_label_key"
  ON "client_server_sequence"("organizationId", "clientId", "label");

CREATE INDEX "client_server_sequence_organizationId_idx"
  ON "client_server_sequence"("organizationId");

CREATE INDEX "client_server_sequence_clientId_idx"
  ON "client_server_sequence"("clientId");

ALTER TABLE "client_server_sequence"
  ADD CONSTRAINT "client_server_sequence_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "client_server_sequence"
  ADD CONSTRAINT "client_server_sequence_clientId_fkey"
  FOREIGN KEY ("clientId") REFERENCES "client"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
