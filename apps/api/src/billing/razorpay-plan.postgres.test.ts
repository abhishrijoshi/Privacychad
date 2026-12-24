import { RazorpayBillingProvider } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { BYOK_TIERS } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getOnboardingChecklist } from "../account/onboarding-checklist.js";
import { deploymentModelAccess } from "../routes/shared.js";
import { createBillingService } from "./billing.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

/** The few Razorpay calls a purchase makes, kept in memory. */
function fakeRazorpay() {
  const plans: Record<string, unknown>[] = [];
  const subscriptions: Record<string, unknown>[] = [];
  const invoices: Record<string, unknown>[] = [];
  const now = () => Math.floor(Date.now() / 1000);
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const page = (items: unknown[]) => Response.json({ count: items.length, items });
    const list = url.pathname === "/v1/plans" ? plans : subscriptions;
    if (url.pathname === "/v1/invoices") return page(invoices);
    if (init?.method === "POST") {
      const made = {
        ...body,
        id: `${list === plans ? "plan" : "sub"}_${list.length + 1}`,
        status: "created",
        current_start: null,
        current_end: null,
        ended_at: null,
        created_at: now(),
      };
      list.push(made);
      return Response.json(made);
    }
    const id = url.pathname.split("/")[3];
    return id ? Response.json(list.find((item) => item.id === id)) : page(list);
  }) as typeof globalThis.fetch;
  return {
    fetch,
    pay() {
      const end = now() + 30 * 86_400;
      Object.assign(subscriptions[0]!, {
        status: "active",
        current_start: now(),
        current_end: end,
      });
      invoices.push({
        id: "inv_1",
        subscription_id: subscriptions[0]!.id,
        status: "paid",
        amount_paid: BYOK_TIERS.standard.monthlyPriceCents,
        paid_at: now(),
        billing_end: end,
      });
    },
  };
}

dbTests("plans billed through Razorpay", () => {
  const stamp = `${process.pid}-${Date.now()}`;
  const userId = `rzp-owner-${stamp}`;
  const organizationId = `rzp-org-${stamp}`;
  const spaceId = `rzp-space-${stamp}`;
  const actor: Actor = {
    userId,
    spaceId,
    email: `rzp-${stamp}@example.test`,
    isDeploymentOwner: false,
  };
  let prisma: PrismaClient;
  let db: ReturnType<typeof createDb>;

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = asSystem(db.prisma);
    const createdAt = new Date();
    await prisma.user.create({
      data: { id: userId, name: "Demo owner", email: actor.email, emailVerified: false },
    });
    await prisma.organization.create({
      data: { id: organizationId, name: "Razorpay fixture", slug: organizationId, createdAt },
    });
    await prisma.space.create({
      data: { id: spaceId, organizationId, name: "Personal", isDefault: true },
    });
    await prisma.member.create({
      data: { id: `member-${stamp}`, organizationId, userId, role: "owner", createdAt },
    });
  });
  afterAll(async () => {
    await prisma.organization.delete({ where: { id: organizationId } });
    await prisma.user.delete({ where: { id: userId } });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  it("sells the own-key plan, opens access once it is paid, and never offers credits", async () => {
    const razorpay = fakeRazorpay();
    const mails: string[] = [];
    const billing = createBillingService({
      prisma,
      provider: new RazorpayBillingProvider({
        keyId: "rzp_test_key",
        keySecret: "test-key-secret",
        webhookSecret: "test-webhook-secret",
        publicUrl: "https://example.test",
        apiBase: "https://razorpay.test",
        fetch: razorpay.fetch,
      }),
      webOrigin: "https://example.test",
      managedModelsAvailable: true,
      scheduleLifecycleEmail: async (kind) => void mails.push(kind),
    });
    await expect(billing.status(actor)).resolves.toMatchObject({
      access: false,
      byokPriceCents: BYOK_TIERS.standard.monthlyPriceCents,
      creditPurchasesEnabled: false,
    });
    await expect(billing.modelFundingAccess?.(actor)).resolves.toMatchObject({
      creditPurchasesEnabled: false,
    });

    const { url } = await billing.selectFunding(actor, "byok", "mobile", "month");
    expect(url).toContain("checkout/sub_1");
    razorpay.pay();
    await billing.syncForActor(actor);
    await expect(billing.status(actor)).resolves.toMatchObject({ access: true, funding: "byok" });

    // A plan here pays for the app, never for the server's own model key.
    expect(billing.creditPurchasesEnabled).toBe(false);
    expect(mails).not.toContain("model-credit");
    await getOnboardingChecklist(
      { prisma, billingEnabled: billing.creditPurchasesEnabled === true },
      actor,
    );
    await expect(prisma.modelCreditEntry.count({ where: { organizationId } })).resolves.toBe(0);
    const deps = { prisma, billing, env: { deploymentModelConfigured: true } } as unknown;
    await expect(
      deploymentModelAccess(deps as Parameters<typeof deploymentModelAccess>[0], actor, null),
    ).resolves.toMatchObject({ hasDeployment: false, creditsAvailable: false });
  });
});
