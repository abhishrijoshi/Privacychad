import type { PrivacyActivity, PrivacyActivityPage, PrivacySwap } from "@rakazo/contracts";
import { PRIVACY_ACTIVITY_RETENTION_DAYS, PrivacySwapSchema } from "@rakazo/contracts";
import * as z from "zod";
import { readJsonColumn } from "../database/json-column.js";
import { runAsSystem } from "../database/row-security.js";
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";

type Db = Prisma.TransactionClient;

export interface PrivacyActivityInput {
  spaceId: string;
  userId: string;
  botId?: string | null;
  runId?: string | null;
  provider: string;
  model: string;
  host: string;
  swaps: readonly PrivacySwap[];
}

/** Written from the model-call path, which runs outside any person's session. */
export function recordPrivacyActivity(db: PrismaClient, input: PrivacyActivityInput) {
  return runAsSystem("record privacy activity", () =>
    db.privacyActivity.create({
      data: {
        ...input,
        botId: input.botId ?? null,
        runId: input.runId ?? null,
        swaps: [...input.swaps],
      },
      select: { id: true },
    }),
  );
}

/** One person's requests in one Space, newest first. Row security also limits reads to them. */
export async function listPrivacyActivity(
  db: Db,
  owner: { spaceId: string; userId: string },
  { cursor, limit }: { cursor?: string; limit: number },
): Promise<PrivacyActivityPage> {
  const rows = await db.privacyActivity.findMany({
    where: { spaceId: owner.spaceId, userId: owner.userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      createdAt: true,
      botId: true,
      provider: true,
      model: true,
      host: true,
      swaps: true,
    },
  });
  const page = rows.slice(0, limit);
  const botIds = [...new Set(page.flatMap(({ botId }) => (botId ? [botId] : [])))];
  const bots = botIds.length
    ? await db.bot.findMany({ where: { id: { in: botIds } }, select: { id: true, name: true } })
    : [];
  const botNames = new Map(bots.map(({ id, name }) => [id, name]));
  const items = page.map(
    (row): PrivacyActivity => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      botName: (row.botId && botNames.get(row.botId)) || null,
      provider: row.provider,
      model: row.model,
      host: row.host,
      swaps: readJsonColumn(
        z.array(PrivacySwapSchema),
        row.swaps,
        { table: "privacy_activity", column: "swaps", id: row.id },
        { fallback: [] },
      ),
    }),
  );
  return { items, nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
}

const PRUNE_BATCH_SIZE = 500;

export function prunePrivacyActivity(db: PrismaClient, now: Date) {
  const expiresAt = new Date(now.getTime() - PRIVACY_ACTIVITY_RETENTION_DAYS * 24 * 60 * 60_000);
  return runAsSystem("prune privacy activity", async () => {
    let total = 0;
    for (;;) {
      const removed = await db.$executeRaw`
        DELETE FROM privacy_activity
        WHERE id IN (
          SELECT id FROM privacy_activity WHERE "createdAt" <= ${expiresAt}
          ORDER BY "createdAt", id LIMIT ${PRUNE_BATCH_SIZE} FOR UPDATE SKIP LOCKED
        )
      `;
      total += removed;
      if (removed < PRUNE_BATCH_SIZE) return total;
    }
  });
}
