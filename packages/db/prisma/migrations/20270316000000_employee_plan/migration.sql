-- Additive: the previous release reads neither.
ALTER TABLE "bot_employments" ADD COLUMN "plan" JSONB;
ALTER TABLE "bot_employments" ADD COLUMN "takenOver" JSONB NOT NULL DEFAULT '[]';
