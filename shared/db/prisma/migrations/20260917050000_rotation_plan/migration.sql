-- Durable, resumable IP rotations.
--
-- A rotation spans hours because DNS has to propagate, so its state cannot live
-- in a request or a queue job's memory. If the process dies partway, the plan
-- has to be able to say exactly which steps completed — otherwise a retry
-- risks repeating a step that already moved nameservers or destroyed a server.
--
-- Purely additive: two new tables, no changes to existing ones.

CREATE TABLE IF NOT EXISTS "rotation_plan" (
  "id"              TEXT PRIMARY KEY,
  "organizationId"  TEXT NOT NULL,
  "status"          TEXT NOT NULL DEFAULT 'proposed',
  "trigger"         JSONB NOT NULL DEFAULT '{}',
  "sourceServerId"  TEXT,
  "targetServerIds" TEXT[] NOT NULL DEFAULT '{}',
  "assignment"      JSONB NOT NULL DEFAULT '{}',
  "constraints"     JSONB NOT NULL DEFAULT '{}',
  "approvedBy"      TEXT,
  "approvedAt"      TIMESTAMP(3),
  "startedAt"       TIMESTAMP(3),
  "completedAt"     TIMESTAMP(3),
  "failureReason"   TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rotation_plan_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "rotation_plan_organizationId_idx" ON "rotation_plan"("organizationId");
CREATE INDEX IF NOT EXISTS "rotation_plan_status_idx"         ON "rotation_plan"("status");

CREATE TABLE IF NOT EXISTS "rotation_step" (
  "id"           TEXT PRIMARY KEY,
  "planId"       TEXT NOT NULL,
  "sequence"     INTEGER NOT NULL,
  "step"         TEXT NOT NULL,
  "status"       TEXT NOT NULL DEFAULT 'pending',
  "irreversible" BOOLEAN NOT NULL DEFAULT false,
  "input"        JSONB NOT NULL DEFAULT '{}',
  "output"       JSONB NOT NULL DEFAULT '{}',
  "error"        TEXT,
  "startedAt"    TIMESTAMP(3),
  "endedAt"      TIMESTAMP(3),
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rotation_step_planId_fkey"
    FOREIGN KEY ("planId") REFERENCES "rotation_plan"("id") ON DELETE CASCADE
);

-- One row per sequence per plan: makes step creation idempotent, so a resumed
-- plan cannot end up with duplicate steps.
CREATE UNIQUE INDEX IF NOT EXISTS "rotation_step_planId_sequence_key" ON "rotation_step"("planId", "sequence");
CREATE INDEX IF NOT EXISTS "rotation_step_planId_idx" ON "rotation_step"("planId");
CREATE INDEX IF NOT EXISTS "rotation_step_status_idx" ON "rotation_step"("status");
