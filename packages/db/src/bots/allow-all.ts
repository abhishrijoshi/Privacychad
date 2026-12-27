import { randomUUID } from "node:crypto";
import type { AllowAllAgent, AllowAllStatus } from "@rakazo/contracts";
import { ALLOW_ALL_HOURS } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { GUEST_ROLE } from "../billing/billing.js";
import type { PrismaClient } from "../database/client.js";

/** The person it belongs to, the agent it is for, and that agent's Space. */
type Scope = { userId: string; spaceId: string; botId: string };
type Db = Pick<PrismaClient, "$queryRaw" | "approvalGrant" | "bot" | "space">;

/** Every kind starts with this and ends with the agent's id, so a person has one for each agent. */
const KIND = "allow_all:";
const OFF: AllowAllStatus = { active: false, until: null, remainingMs: 0 };

class AllowAllNotPermittedError extends ClientError {
  constructor(message: string) {
    super("FORBIDDEN", message);
    this.name = "AllowAllNotPermittedError";
  }
}

/**
 * Why this person may not use Allow all in this Space, if they may not: their organization makes
 * everyone ask, or they are only a guest in it. Checked when it starts and again at every call.
 */
export async function allowAllRefusal(
  db: Pick<Db, "space">,
  scope: Pick<Scope, "userId" | "spaceId">,
  feature: "Allow all" | "Employee mode" = "Allow all",
): Promise<AllowAllNotPermittedError | undefined> {
  const space = await db.space.findUnique({
    where: { id: scope.spaceId },
    select: {
      organization: {
        select: {
          allowNeverAsk: true,
          members: { where: { userId: scope.userId }, select: { role: true } },
        },
      },
    },
  });
  if (!space?.organization.allowNeverAsk)
    return new AllowAllNotPermittedError(
      `Your organization asks for approvals, so ${feature} is off here.`,
    );
  const [member] = space.organization.members;
  if (!member || member.role === GUEST_ROLE)
    return new AllowAllNotPermittedError(`Guests can't use ${feature}.`);
  return undefined;
}

type Running = { botId: string; expiresAt: Date; remainingMs: number };

/** Those that run now, by the database's clock. */
async function running(db: Pick<Db, "$queryRaw">, userId: string): Promise<Running[]> {
  const rows = await db.$queryRaw<Array<{ kind: string; expiresAt: Date; remainingMs: number }>>`
    SELECT "kind", "expiresAt",
      (extract(epoch FROM "expiresAt" - clock_timestamp()) * 1000)::float8 AS "remainingMs"
    FROM "approval_grants"
    WHERE "userId" = ${userId} AND starts_with("kind", ${KIND}) AND "expiresAt" > clock_timestamp()`;
  return rows.map(({ kind, expiresAt, remainingMs }) => ({
    botId: kind.slice(KIND.length),
    expiresAt,
    remainingMs: Math.max(0, Math.ceil(remainingMs)),
  }));
}

const statusOf = ({ expiresAt, remainingMs }: Running): AllowAllStatus => ({
  active: true,
  until: expiresAt.toISOString(),
  remainingMs,
});

/** Read from the database every time, by its clock, so an end or a Stop counts at the next call. */
export async function allowAllStatus(db: Db, scope: Scope): Promise<AllowAllStatus> {
  const own = (await running(db, scope.userId)).find(({ botId }) => botId === scope.botId);
  return own && !(await allowAllRefusal(db, scope)) ? statusOf(own) : OFF;
}

async function runningAgents(db: Db, userId: string) {
  const grants = await running(db, userId);
  if (!grants.length) return [];
  const bots = await db.bot.findMany({
    where: { id: { in: grants.map(({ botId }) => botId) }, userId, archivedAt: null },
    select: { id: true, name: true, spaceId: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  const refused = new Set<string>();
  for (const spaceId of new Set(bots.map((bot) => bot.spaceId)))
    if (await allowAllRefusal(db, { userId, spaceId })) refused.add(spaceId);
  return bots
    .filter(({ spaceId }) => !refused.has(spaceId))
    .map(({ id, name }) => ({ name, ...grants.find(({ botId }) => botId === id)! }));
}

/** The person's agents it runs for, in every Space, so its caller reads across Spaces. */
export async function listAllowAll(db: Db, userId: string): Promise<AllowAllAgent[]> {
  return (await runningAgents(db, userId)).map(({ botId, name, remainingMs }) => ({
    botId,
    name,
    remainingMs,
  }));
}

/** compat-shim(after v0.41.0): the longest one, for apps from before it was for one agent. */
export async function longestAllowAll(db: Db, userId: string): Promise<AllowAllStatus> {
  const [longest] = (await runningAgents(db, userId)).sort((a, b) => b.remainingMs - a.remainingMs);
  return longest ? statusOf(longest) : OFF;
}

/**
 * Starts the 8 hours for one of the person's own agents, or starts them again. Only a signed-in
 * person's own request may call it.
 */
export async function startAllowAll(
  db: Db,
  { userId, botId }: Pick<Scope, "userId" | "botId">,
): Promise<AllowAllAgent> {
  const bot = await db.bot.findFirst({
    where: { id: botId, userId, archivedAt: null },
    select: { name: true, spaceId: true },
  });
  if (!bot) throw new AllowAllNotPermittedError("You can allow all only for your own agents.");
  const refused = await allowAllRefusal(db, { userId, spaceId: bot.spaceId });
  if (refused) throw refused;
  const [started] = await db.$queryRaw<Array<{ remainingMs: number }>>`
    INSERT INTO "approval_grants" ("id", "userId", "kind", "startedAt", "expiresAt")
    VALUES (
      ${randomUUID()}, ${userId}, ${KIND + botId}, clock_timestamp(),
      clock_timestamp() + ${ALLOW_ALL_HOURS}::int * interval '1 hour'
    )
    ON CONFLICT ("userId", "kind") DO UPDATE
      SET "startedAt" = EXCLUDED."startedAt", "expiresAt" = EXCLUDED."expiresAt"
    RETURNING (extract(epoch FROM "expiresAt" - clock_timestamp()) * 1000)::float8 AS "remainingMs"`;
  return { botId, name: bot.name, remainingMs: Math.max(0, Math.ceil(started!.remainingMs)) };
}

/** Ends it at once for one agent, or for all of the person's agents. */
export async function stopAllowAll(
  db: Pick<Db, "approvalGrant">,
  userId: string,
  botId?: string,
): Promise<AllowAllStatus> {
  await db.approvalGrant.deleteMany({
    where: { userId, kind: botId === undefined ? { startsWith: KIND } : KIND + botId },
  });
  return OFF;
}
