-- Additive: the previous release never reads these. Customers and earnings name an organization
-- without a foreign key, so what a creator is owed outlives a deleted account.
CREATE TABLE "creator_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shareBps" INTEGER NOT NULL,
    "months" INTEGER NOT NULL,
    "payoutNote" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "creator_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "creator_codes_code_key" ON "creator_codes"("code");

CREATE TABLE "creator_customers" (
    "organizationId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "firstPaidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "creator_customers_pkey" PRIMARY KEY ("organizationId")
);

CREATE INDEX "creator_customers_creatorId_idx" ON "creator_customers"("creatorId");

CREATE TABLE "creator_earnings" (
    "invoiceId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "shareBps" INTEGER NOT NULL,
    "shareMinor" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "creator_earnings_pkey" PRIMARY KEY ("invoiceId")
);

CREATE INDEX "creator_earnings_creatorId_idx" ON "creator_earnings"("creatorId");

CREATE INDEX "creator_earnings_organizationId_idx" ON "creator_earnings"("organizationId");

CREATE TABLE "creator_payouts" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "creator_payouts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "creator_payouts_creatorId_idx" ON "creator_payouts"("creatorId");

ALTER TABLE "creator_customers" ADD CONSTRAINT "creator_customers_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "creator_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "creator_earnings" ADD CONSTRAINT "creator_earnings_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "creator_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "creator_payouts" ADD CONSTRAINT "creator_payouts_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "creator_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
