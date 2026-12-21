-- Scripts a bot saves for tasks it repeats (see BotScript in schema.prisma).
CREATE TABLE "bot_scripts" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'bash',
    "path" TEXT NOT NULL,
    "inputs" JSONB NOT NULL DEFAULT '[]',
    "reason" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lastRunAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bot_scripts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bot_scripts_botId_name_key" ON "bot_scripts"("botId", "name");
CREATE INDEX "bot_scripts_spaceId_botId_idx" ON "bot_scripts"("spaceId", "botId");

ALTER TABLE "bot_scripts" ADD CONSTRAINT "bot_scripts_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bot_scripts" ADD CONSTRAINT "bot_scripts_botId_fkey" FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bot_scripts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY bot_scripts_tenant ON "bot_scripts"
  USING ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY bot_scripts_system ON "bot_scripts"
  USING (current_setting('app.rls_bypass', true) = 'on');
