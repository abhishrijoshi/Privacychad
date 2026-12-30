import { randomUUID } from "node:crypto";
import type { SandboxProvider } from "@rakazo/adapter-kit";
import { RazorpayBillingProvider, sandboxAllowanceUsedUp } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { BYOK_TIERS, SANDBOX_HOURLY_COST_MICROS, TRIAL_DAYS } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  keepOrganizationTrialUse,
  memberHasModelAccess,
  sandboxAllowancePlan,
  spaceHasModelAccess,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createBillingService } from "./billing.js";
import { withFreeTrial } from "./free-trial.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** A computer on this server that uses its hours while it runs, like a metered Docker one. */
const sandbox = {
  describe: () => ({ id: "docker" }),
  billsWhileRunning: () => true,
} as unknown as SandboxProvider;

dbTests("free trial without a card", () => {
  const stamp = randomUUID().slice(0, 8);
  let prisma: PrismaClient;
  let db: ReturnType<typeof createDb>;
  const users: string[] = [];
  const organizations: string[] = [];
  const since = new Date();

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = asSystem(db.prisma);
    await prisma.deploymentSettings.upsert({
      where: { id: "default" },
      create: { id: "default", modelCreditsEnabled: true },
      update: { modelCreditsEnabled: true },
    });
  });
  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: { in: organizations } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.freeTrialClaim.deleteMany({ where: { createdAt: { gte: since } } });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  const billing = (verifyEmail = true) => {
    const provider = new RazorpayBillingProvider({
      keyId: "rzp_test_key",
      keySecret: "test-key-secret",
      webhookSecret: "test-webhook-secret",
      publicUrl: "https://example.test",
      apiBase: "https://razorpay.test",
      fetch: async () => Response.json({ count: 0, items: [] }),
    });
    const service = createBillingService({
      prisma,
      provider,
      sandbox,
      webOrigin: "https://example.test",
    });
    return withFreeTrial(service, { prisma, provider, secret: "test-secret", verifyEmail });
  };

  async function person(email: string, emailVerified = true) {
    const id = `trial-${stamp}-${randomUUID().slice(0, 8)}`;
    await prisma.user.create({ data: { id, name: "Demo owner", email, emailVerified } });
    users.push(id);
    return { userId: id, email, isDeploymentOwner: false };
  }
  async function organizationOf(owner: Omit<Actor, "spaceId">, name = "org"): Promise<Actor> {
    const id = `${owner.userId}-${name}`;
    await prisma.organization.create({
      data: {
        id,
        name: "Trial fixture",
        slug: id,
        createdAt: new Date(),
        members: { create: { id, userId: owner.userId, role: "owner", createdAt: new Date() } },
      },
    });
    organizations.push(id);
    await prisma.space.create({
      data: { id, organizationId: id, name: "Personal", isDefault: true },
    });
    await prisma.spaceMember.create({
      data: { id, spaceId: id, userId: owner.userId, organizationId: id, createdAt: new Date() },
    });
    return { ...owner, spaceId: id };
  }
  const signUp = async (email: string, verified = true) =>
    organizationOf(await person(email, verified));
  const connectAi = (actor: Actor) =>
    prisma.userModelCredential.create({
      data: { userId: actor.userId, provider: "openai", label: "Mine", secretId: randomUUID() },
    });

  it("waits for an AI, then gives 7 days with no charge and says so", async () => {
    const service = billing();
    const actor = await signUp(`wait-${stamp}@example.test`);
    await expect(service.status(actor)).resolves.toMatchObject({
      freeTrial: "ready",
      access: true,
      trialDays: TRIAL_DAYS,
      byokFreeUntil: null,
    });
    // Opening the app is not running a bot.
    await expect(spaceHasModelAccess(prisma, actor.spaceId)).resolves.toBe(false);

    await connectAi(actor);
    await service.startFreeTrial!(actor);
    const status = await service.status(actor);
    expect(status).toMatchObject({
      freeTrial: "active",
      access: true,
      computerHoursLeft: 3,
      computerHoursResetAt: null,
      byokPriceCents: BYOK_TIERS.standard.monthlyPriceCents,
      state: "none",
      hasCustomer: false,
    });
    expect(status.byokTiers?.map(({ tier }) => tier)).toEqual(["standard", "pro", "max", "ultra"]);
    const left = Date.parse(status.byokFreeUntil!) - Date.now();
    expect(left).toBeGreaterThan(TRIAL_DAYS * DAY_MS - HOUR_MS);
    expect(left).toBeLessThanOrEqual(TRIAL_DAYS * DAY_MS);
    await expect(memberHasModelAccess(prisma, actor)).resolves.toBe(true);
  });

  it("starts one trial however many requests ask at once, across organizations too", async () => {
    const service = billing();
    const owner = await person(`race-${stamp}@example.test`);
    const actors = [await organizationOf(owner, "a"), await organizationOf(owner, "b")];
    // The same mailbox under another spelling, on another account.
    actors.push(await signUp(`race-${stamp}+x@example.test`));
    for (const actor of actors) await connectAi(actor);
    await Promise.all(
      actors.flatMap((actor) => Array(6).fill(actor)).map((a) => service.status(a)),
    );
    const started = await prisma.freeByokTier.findMany({
      where: { organizationId: { in: actors.map((actor) => actor.spaceId) } },
    });
    expect(started).toHaveLength(1);
  });

  it("gives nothing to an address that had one, after its account is gone", async () => {
    const service = billing();
    const email = `gone-${stamp}@example.test`;
    const first = await signUp(email);
    await connectAi(first);
    await service.status(first);
    const changed = `changed-${stamp}@example.test`;
    await prisma.user.update({ where: { id: first.userId }, data: { email: changed } });
    await keepOrganizationTrialUse(prisma, first.spaceId);
    await service.cancelForDeletedUser(first.userId);
    await prisma.organization.delete({ where: { id: first.spaceId } });
    await prisma.user.delete({ where: { id: first.userId } });

    for (const again of [email, changed]) {
      const actor = await signUp(again);
      await connectAi(actor);
      const status = await service.status(actor);
      expect(status.access).toBe(false);
      expect(status.freeTrial).toBeUndefined();
    }
  });

  it("asks for a confirmed address where the server can send mail", async () => {
    const actor = await signUp(`unverified-${stamp}@example.test`, false);
    await connectAi(actor);
    await expect(billing().status(actor)).resolves.toMatchObject({
      access: false,
      freeTrial: "verify_email",
    });
    await prisma.user.update({ where: { id: actor.userId }, data: { emailVerified: true } });
    await expect(billing().status(actor)).resolves.toMatchObject({ freeTrial: "active" });
  });

  it("ends once 3 computer hours are used, in whatever month, and gives none back", async () => {
    const service = billing();
    const actor = await signUp(`hours-${stamp}@example.test`);
    await connectAi(actor);
    await service.status(actor);
    const organizationId = actor.spaceId;
    // As if it began before the month turned.
    const startedAt = new Date(Date.UTC(2026, 0, 30));
    vi.useFakeTimers({ now: new Date(Date.UTC(2026, 1, 2)), toFake: ["Date"] });
    try {
      const expiresAt = new Date(startedAt.getTime() + TRIAL_DAYS * DAY_MS);
      await prisma.freeByokTier.updateMany({
        where: { organizationId },
        data: { startedAt, expiresAt },
      });
      await prisma.modelCreditAccount.update({
        where: { organizationId },
        data: { byokFreeUntil: expiresAt },
      });
      const ran = (from: number, hours: number, spaceId: string | null = organizationId) =>
        prisma.computerRun.create({
          data: {
            computerId: `computer-${stamp}`,
            userId: actor.userId,
            spaceId,
            kind: "docker",
            startedAt: new Date(startedAt.getTime() + from * HOUR_MS),
            endedAt: new Date(startedAt.getTime() + (from + hours) * HOUR_MS),
          },
        });
      // One of the hours was in a Space deleted since.
      await ran(1, 1);
      await ran(3, 1, null);
      const computer = { spaceId: organizationId, kind: "docker" };
      await expect(sandboxAllowanceUsedUp({ prisma, sandbox }, computer)).resolves.toBe(false);
      await expect(service.status(actor)).resolves.toMatchObject({
        freeTrial: "active",
        computerHoursLeft: 1,
      });
      await ran(20, 1);
      await expect(sandboxAllowanceUsedUp({ prisma, sandbox }, computer)).resolves.toBe(true);
      await expect(memberHasModelAccess(prisma, actor)).resolves.toBe(false);
      await expect(service.status(actor)).resolves.toMatchObject({
        freeTrial: "ended",
        access: false,
        computerHoursLeft: 0,
      });
      const plan = await sandboxAllowancePlan(
        prisma,
        organizationId,
        new Date(Date.UTC(2026, 5, 1)),
      );
      expect((plan!.limitCents * 10_000) / SANDBOX_HOURLY_COST_MICROS).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends after its days, and a paid plan opens the app again", async () => {
    const service = billing();
    const actor = await signUp(`days-${stamp}@example.test`);
    await connectAi(actor);
    await service.status(actor);
    const organizationId = actor.spaceId;
    const past = new Date(Date.now() - 1000);
    await prisma.freeByokTier.updateMany({ where: { organizationId }, data: { expiresAt: past } });
    await prisma.modelCreditAccount.update({
      where: { organizationId },
      data: { byokFreeUntil: past },
    });
    await expect(memberHasModelAccess(prisma, actor)).resolves.toBe(false);
    // Connecting another AI, or a second organization, starts nothing.
    await connectAi(actor);
    await expect(service.status(actor)).resolves.toMatchObject({
      freeTrial: "ended",
      access: false,
    });
    const second = await organizationOf(actor, "second");
    const other = await service.status(second);
    expect(other).toMatchObject({ access: false });
    expect(other.freeTrial).toBeUndefined();

    await prisma.billingAccount.create({
      data: {
        organizationId,
        customerId: `customer-${stamp}`,
        status: "active",
        byokTier: "pro",
        byokPriceCents: BYOK_TIERS.pro.monthlyPriceCents,
        subscribedAt: new Date(),
        currentPeriodStartsAt: new Date(),
      },
    });
    const paid = await service.status(actor);
    expect(paid).toMatchObject({ access: true, byokTier: "pro", computerHoursLeft: 40 });
    expect(paid.freeTrial).toBeUndefined();
  });

  it("leaves someone on the old paid Trial as they were", async () => {
    const service = billing();
    const actor = await signUp(`old-${stamp}@example.test`);
    await connectAi(actor);
    await prisma.billingAccount.create({
      data: {
        organizationId: actor.spaceId,
        customerId: `customer-old-${stamp}`,
        status: "active",
        byokTier: "trial",
        byokPriceCents: BYOK_TIERS.trial.monthlyPriceCents,
        subscribedAt: new Date(),
        paidAt: new Date(),
        currentPeriodStartsAt: new Date(),
      },
    });
    const status = await service.status(actor);
    expect(status).toMatchObject({
      access: true,
      byokTier: "trial",
      byokPriceCents: BYOK_TIERS.trial.monthlyPriceCents,
      computerHoursLeft: 3,
    });
    expect(status.freeTrial).toBeUndefined();
  });
});
