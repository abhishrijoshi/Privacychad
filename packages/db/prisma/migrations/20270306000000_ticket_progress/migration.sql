-- Nullable and without a default, so Postgres changes only the catalog and the previous release keeps working.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "tickets" ADD COLUMN "progress" INTEGER;
