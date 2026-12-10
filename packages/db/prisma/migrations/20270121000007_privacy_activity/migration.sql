-- CreateTable
CREATE TABLE "privacy_activity" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "botId" TEXT,
    "runId" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "swaps" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "privacy_activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "privacy_activity_userId_spaceId_createdAt_idx" ON "privacy_activity"("userId", "spaceId", "createdAt");

-- CreateIndex
CREATE INDEX "privacy_activity_createdAt_idx" ON "privacy_activity"("createdAt");

-- AddForeignKey
ALTER TABLE "privacy_activity" ADD CONSTRAINT "privacy_activity_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "privacy_activity" ADD CONSTRAINT "privacy_activity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakazo_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "privacy_activity" TO rakazo_app;
  END IF;
END $$;

-- What a request hid belongs to the person who made it: no one else in the Space sees it.
ALTER TABLE "privacy_activity" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "privacy_activity_tenant" ON "privacy_activity"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), '')
      AND "userId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY "privacy_activity_system" ON "privacy_activity"
    USING ((SELECT app_rls_bypass()));
