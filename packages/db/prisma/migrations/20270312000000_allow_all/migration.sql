-- Additive: the previous release never reads this table, so its workers go on asking.
CREATE TABLE "approval_grants" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approval_grants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "approval_grants_userId_kind_key" ON "approval_grants"("userId", "kind");

ALTER TABLE "approval_grants" ADD CONSTRAINT "approval_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A user's own, in every Space, as spending_limits.
ALTER TABLE "approval_grants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY approval_grants_tenant ON "approval_grants"
  USING ("userId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY approval_grants_system ON "approval_grants"
  USING ((SELECT app_rls_bypass()));
