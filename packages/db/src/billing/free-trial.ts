import { createHmac } from "node:crypto";
import { isMessagingEmail } from "@rakazo/core";
import type { Prisma, PrismaClient } from "../database/client.js";
import { isUniqueViolation } from "../database/prisma-errors.js";
import {
  byokFreeUntil,
  GUEST_ROLE,
  hasBillingAccess,
  isOwnerRole,
  needsBillingPortal,
  ownerHadTrial,
} from "./billing.js";
import { creditAccount } from "./model-credits.js";

/** The tier the free trial's computers and speech run at. */
export const FREE_TRIAL_TIER = "trial";
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * - `ready`: connecting an AI starts it.
 * - `connected`: nothing is left to wait for, so it starts now.
 * - `verify_email`: it needs an owner's confirmed email address first.
 * - `ended`: this organization had it.
 */
export type FreeTrialState = "ready" | "connected" | "verify_email" | "ended";

export type FreeTrialRules = {
  /** Keys the hashes that remember which addresses had a trial. */
  secret: string;
  /** Whether owners must confirm their address first; off where the server sends no email. */
  verifyEmail: boolean;
};

/**
 * One address however it is written: Gmail ignores dots, and most providers deliver
 * `name+anything` to `name`.
 */
export function freeTrialAddress(email: string): string {
  const address = email.trim().toLowerCase();
  const at = address.lastIndexOf("@");
  const domain = address.slice(at + 1).replace(/^googlemail\.com$/, "gmail.com");
  const name = address.slice(0, Math.max(0, at)).replace(/(?<=.)\+.*$/, "");
  return `${domain === "gmail.com" ? name.replaceAll(".", "") : name}@${domain}`;
}

function claimId(secret: string, email: string): string {
  return createHmac("sha256", secret)
    .update(`free-trial:${freeTrialAddress(email)}`)
    .digest("hex");
}

/** The people whose one trial the organization's would be, and whether it is still theirs to take. */
async function trialOwners(
  db: PrismaClient | Prisma.TransactionClient,
  organizationId: string,
): Promise<{ id: string; email: string; emailVerified: boolean }[]> {
  const members = await db.member.findMany({
    where: { organizationId, role: { contains: "owner" } },
    select: { role: true, user: { select: { id: true, email: true, emailVerified: true } } },
  });
  return members.filter((member) => isOwnerRole(member.role)).map((member) => member.user);
}

/** Where the organization stands with its free trial; null when it gets none. */
export async function freeTrialState(
  prisma: PrismaClient,
  organizationId: string,
  rules: FreeTrialRules,
  now = new Date(),
): Promise<FreeTrialState | null> {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      billing: { select: { status: true, subscribedAt: true } },
      modelConnections: { select: { id: true }, take: 1 },
      modelCredits: {
        select: {
          balanceMicros: true,
          byokFreeUntil: true,
          freeByokTiers: { where: { startedAt: { not: null } }, select: { expiresAt: true } },
        },
      },
    },
  });
  if (!organization) return null;
  const { billing, modelCredits } = organization;
  const status = billing?.status ?? null;
  if (billing?.subscribedAt || hasBillingAccess(status) || needsBillingPortal(status)) return null;
  if (modelCredits?.freeByokTiers.length && !byokFreeUntil(modelCredits, now)) return "ended";
  if (modelCredits?.byokFreeUntil || (modelCredits?.balanceMicros ?? 0n) > 0n) return null;
  const owners = await trialOwners(prisma, organizationId);
  if (owners.length === 0 || owners.some((owner) => isMessagingEmail(owner.email))) return null;
  const claimed = await prisma.freeTrialClaim.findFirst({
    where: { id: { in: owners.map((owner) => claimId(rules.secret, owner.email)) } },
    select: { id: true },
  });
  if (claimed) return null;
  for (const owner of owners)
    if (await ownerHadTrial(prisma, owner.id, "byok", organizationId)) return null;
  if (rules.verifyEmail && owners.some((owner) => !owner.emailVerified)) return "verify_email";
  if (organization.modelConnections.length > 0) return "connected";
  const connection = await prisma.userModelCredential.findFirst({
    where: { user: { members: { some: { organizationId, role: { not: GUEST_ROLE } } } } },
    select: { id: true },
  });
  return connection ? "connected" : "ready";
}

/** Thrown to undo a start another request, organization, or account already made. */
class FreeTrialTakenError extends Error {}

/**
 * Starts the organization's free trial of `days`. The owners' mark, the addresses' claims, and the
 * trial itself are written together, so of any number of simultaneous starts for the same person,
 * address, or organization exactly one lands. Returns whether this one did.
 */
export async function startFreeTrial(
  prisma: PrismaClient,
  organizationId: string,
  days: number,
  rules: FreeTrialRules,
): Promise<boolean> {
  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + days * DAY_MS);
  await creditAccount(prisma, organizationId);
  try {
    await prisma.$transaction(async (tx) => {
      const owners = await trialOwners(tx, organizationId);
      const marked = await tx.user.updateMany({
        where: {
          id: { in: owners.map((owner) => owner.id) },
          billingTrialUsedAt: null,
          byokTrialUsedAt: null,
          ...(rules.verifyEmail && { emailVerified: true }),
        },
        data: { byokTrialUsedAt: startedAt },
      });
      if (owners.length === 0 || marked.count !== owners.length) throw new FreeTrialTakenError();
      const claims = new Set(owners.map((owner) => claimId(rules.secret, owner.email)));
      await tx.freeTrialClaim.createMany({ data: [...claims].map((id) => ({ id })) });
      const granted = await tx.modelCreditAccount.updateMany({
        where: { organizationId, byokFreeUntil: null, balanceMicros: { lte: 0n } },
        data: { mode: "byok", byokFreeUntil: expiresAt },
      });
      const subscribed = await tx.billingAccount.count({
        where: { organizationId, subscribedAt: { not: null } },
      });
      if (granted.count === 0 || subscribed > 0) throw new FreeTrialTakenError();
      await tx.freeByokTier.create({
        data: { organizationId, tier: FREE_TRIAL_TIER, startedAt, expiresAt },
      });
    });
    return true;
  } catch (error) {
    if (error instanceof FreeTrialTakenError || isUniqueViolation(error)) return false;
    throw error;
  }
}

/** Ends a running free trial now, keeping any longer free period an operator granted. */
export async function endFreeTrial(
  prisma: PrismaClient,
  organizationId: string,
  now = new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const trial = await tx.freeByokTier.findFirst({
      where: {
        organizationId,
        tier: FREE_TRIAL_TIER,
        startedAt: { not: null },
        expiresAt: { gt: now },
      },
      select: { expiresAt: true },
    });
    if (!trial) return false;
    const { expiresAt } = trial;
    const ended = await tx.freeByokTier.updateMany({
      where: { organizationId, tier: FREE_TRIAL_TIER, expiresAt },
      data: { expiresAt: now },
    });
    if (ended.count === 0) return false;
    await tx.modelCreditAccount.updateMany({
      where: { organizationId, byokFreeUntil: expiresAt },
      data: { byokFreeUntil: now },
    });
    return true;
  });
}

/** Before an account goes, so signing up again with its address brings no second trial. */
export async function keepFreeTrialUse(
  prisma: PrismaClient,
  userId: string,
  rules: Pick<FreeTrialRules, "secret">,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user || !(await ownerHadTrial(prisma, userId, "byok"))) return;
  await prisma.freeTrialClaim.createMany({
    data: [{ id: claimId(rules.secret, user.email) }],
    skipDuplicates: true,
  });
}
