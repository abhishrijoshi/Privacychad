-- Agents already in Employee mode take the calmer pace too; their owner can choose nonstop again.
ALTER TABLE "bot_employments" ADD COLUMN "nonstop" BOOLEAN NOT NULL DEFAULT false;
