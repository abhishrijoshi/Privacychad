-- Additive: the previous release reads neither, so its workers run an employee's routines as plain ones.
ALTER TABLE "routines" ADD COLUMN "role" TEXT;

CREATE TABLE "bot_employments" (
    "botId" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL,
    "pausedAt" TIMESTAMP(3),
    "stalled" INTEGER NOT NULL DEFAULT 0,
    "report" JSONB,
    "log" JSONB NOT NULL DEFAULT '[]',
    "summaryAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bot_employments_pkey" PRIMARY KEY ("botId"),
    CONSTRAINT "bot_employments_botId_fkey" FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "bot_employments_spaceId_idx" ON "bot_employments"("spaceId");

ALTER TABLE "bot_employments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bot_employments_tenant" ON "bot_employments"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY "bot_employments_system" ON "bot_employments"
  USING ((SELECT app_rls_bypass()));
