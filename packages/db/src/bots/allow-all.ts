import { randomUUID } from "node:crypto";
import type { AllowAllStatus } from "@rakazo/contracts";
import { ALLOW_ALL_HOURS } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { GUEST_ROLE } from "../billing/billing.js";
import type { PrismaClient } from "../database/client.js";

/** The person it belongs to, and the Space it is used from. */
type Scope = { userId: string; spaceId: string };
type Db = Pick<PrismaClient, "$queryRaw" | "approvalGrant" | "space">;

const KIND = "allow_all";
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
  scope: Scope,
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
      "Your organization asks for approvals, so Allow all is off here.",
    );
  const [member] = space.organization.members;
  if (!member || member.role === GUEST_ROLE)
    return new AllowAllNotPermittedError("Guests can't use Allow all.");
  return undefined;
}

/** Read from the database every time, by its clock, so an end or a Stop counts at the next call. */
export async function allowAllStatus(db: Db, scope: Scope): Promise<AllowAllStatus> {
  const [grant] = await db.$queryRaw<Array<{ expiresAt: Date; remainingMs: number }>>`
    SELECT "expiresAt",
      (extract(epoch FROM "expiresAt" - clock_timestamp()) * 1000)::float8 AS "remainingMs"
    FROM "approval_grants"
    WHERE "userId" = ${scope.userId} AND "kind" = ${KIND} AND "expiresAt" > clock_timestamp()`;
  if (!grant || (await allowAllRefusal(db, scope))) return OFF;
  return {
    active: true,
    until: grant.expiresAt.toISOString(),
    remainingMs: Math.max(0, Math.ceil(grant.remainingMs)),
  };
}

/** Starts the 8 hours, or starts them again. Only a signed-in person's own request may call it. */
export async function startAllowAll(db: Db, scope: Scope): Promise<AllowAllStatus> {
  const refused = await allowAllRefusal(db, scope);
  if (refused) throw refused;
  await db.$queryRaw`
    INSERT INTO "approval_grants" ("id", "userId", "kind", "startedAt", "expiresAt")
    VALUES (
      ${randomUUID()}, ${scope.userId}, ${KIND}, clock_timestamp(),
      clock_timestamp() + ${ALLOW_ALL_HOURS}::int * interval '1 hour'
    )
    ON CONFLICT ("userId", "kind") DO UPDATE
      SET "startedAt" = EXCLUDED."startedAt", "expiresAt" = EXCLUDED."expiresAt"
    RETURNING 1 AS "started"`;
  return allowAllStatus(db, scope);
}

/** Ends it at once, in every Space. */
export async function stopAllowAll(
  db: Pick<Db, "approvalGrant">,
  userId: string,
): Promise<AllowAllStatus> {
  await db.approvalGrant.deleteMany({ where: { userId, kind: KIND } });
  return OFF;
}
