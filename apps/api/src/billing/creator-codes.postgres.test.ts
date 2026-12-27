import type { BillingPlanPayment } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCreatorCodes } from "./creator-codes.js";

const dbTests = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;
dbTests("creator codes", () => {
  const stamp = `${process.pid}-${Date.now()}`;
  const ids: string[] = [];
  const payments = new Map<string, BillingPlanPayment[]>();
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let creators: ReturnType<typeof createCreatorCodes>;

  beforeAll(() => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = asSystem(db.prisma);
    creators = createCreatorCodes({
      prisma,
      webOrigin: "https://app.example.test",
      provider: {
        listPlanPayments: async (customerId, since) =>
          (payments.get(customerId) ?? []).filter((p) => p.createdAt >= since),
      },
    });
  });

  afterAll(async () => {
    const mine = { creator: { code: { endsWith: stamp } } };
    await prisma.creatorPayout.deleteMany({ where: mine });
    await prisma.creatorEarning.deleteMany({ where: mine });
    await prisma.creatorCustomer.deleteMany({ where: mine });
    await prisma.creatorCode.deleteMany({ where: { code: { endsWith: stamp } } });
    await prisma.organization.deleteMany({ where: { id: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  async function customer(name: string) {
    const id = `creator-${name}-${stamp}`;
    ids.push(id);
    await prisma.user.create({
      data: { id, name, email: `${id}@rakazo.test`, emailVerified: true },
    });
    await prisma.organization.create({
      data: { id, name, slug: id, createdAt: new Date(), billing: { create: { customerId: id } } },
    });
    await prisma.member.create({
      data: { id, organizationId: id, userId: id, role: "owner", createdAt: new Date() },
    });
    payments.set(id, []);
    return id;
  }

  /** The customer pays on the 31st, or that month's last day, `month` months after January. */
  function pay(id: string, month: number, amountCents = 10_000) {
    const payment = {
      invoiceId: `inv-${month}-${id}`,
      amountCents,
      currency: "inr",
      createdAt: new Date(Date.UTC(2027, month + 1, 0, month === 0 ? 12 : 6)),
      reversed: false,
    };
    payments.get(id)!.push(payment);
    return payment;
  }

  async function creator(name: string, percent: number, months: number) {
    const code = `${name}-${stamp}`;
    await creators.save({ code, name, percent, months, payoutNote: "", active: true });
    const read = async () => (await creators.list()).find((c) => c.code === code)!;
    return { code, read };
  }

  it("pays each creator their own percent for their own months, each invoice once", async () => {
    const five = await creator("five", 5, 6);
    const ten = await creator("ten", 12.5, 2);
    const [short, long, other] = [
      await customer("short"),
      await customer("long"),
      await customer("other"),
    ];
    await creators.claim(short, five.code.toUpperCase());
    await creators.claim(long, five.code);
    // The first code stays.
    await creators.claim(long, ten.code);
    await creators.claim(other, ten.code);
    for (let month = 0; month < 8; month += 1) {
      if (month < 2) pay(short, month);
      pay(long, month);
      pay(other, month);
    }
    for (const id of [short, long, other, short, long, other]) await creators.record(id);
    // Rs 100 for 2 months is Rs 10; Rs 100 for 8 months stops at 6 of them, Rs 30.
    expect(await five.read()).toMatchObject({ customers: 2, paying: 2, earnedMinor: 4_000 });
    expect(await ten.read()).toMatchObject({ customers: 1, paying: 1, earnedMinor: 2_500 });
  });

  it("keeps what was earned when terms change, and takes refunds off what is owed", async () => {
    const { code, read } = await creator("terms", 5, 6);
    const id = await customer("terms");
    await creators.claim(id, code);
    const first = pay(id, 0);
    await creators.record(id);
    const { id: creatorId } = await read();
    await creators.markPaid(creatorId, 500, "admin");
    await expect(creators.markPaid(creatorId, 500, "admin")).rejects.toThrow("changed");
    await creators.save({
      id: creatorId,
      code,
      name: "terms",
      percent: 20,
      months: 1,
      payoutNote: "",
      active: false,
    });
    pay(id, 1);
    await creators.record(id);
    expect(await read()).toMatchObject({ earnedMinor: 2_500, paidMinor: 500, owedMinor: 2_000 });
    Object.assign(first, { amountCents: 0, reversed: true });
    await creators.record(id);
    expect(await read()).toMatchObject({ earnedMinor: 2_000, owedMinor: 1_500, active: false });
    expect(await creators.claim(await customer("late"), code)).toBe(false);
  });

  it("refuses a link after paying, but lets an admin add that customer with past payments", async () => {
    const { code, read } = await creator("added", 5, 6);
    const id = await customer("added");
    pay(id, 0);
    await prisma.billingAccount.update({
      where: { organizationId: id },
      data: { paidAt: new Date() },
    });
    await creators.claim(id, code);
    const { id: creatorId, customers } = await read();
    expect(customers).toBe(0);
    await creators.attach(creatorId, `${id}@RAKAZO.test`);
    expect(await read()).toMatchObject({ customers: 1, earnedMinor: 500 });
    await expect(creators.attach(creatorId, `${id}@rakazo.test`)).rejects.toThrow("already");
    await expect(creators.attach(creatorId, "nobody@rakazo.test")).rejects.toThrow("No account");
  });
});
