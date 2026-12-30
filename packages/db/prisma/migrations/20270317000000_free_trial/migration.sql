-- Additive: the previous release never reads these. A claim names nobody and has no foreign key,
-- so an address that had its free trial still counts after its account is deleted.
ALTER TABLE "free_byok_tiers" ADD COLUMN "startedAt" TIMESTAMP(3);

CREATE TABLE "free_trial_claims" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "free_trial_claims_pkey" PRIMARY KEY ("id")
);
