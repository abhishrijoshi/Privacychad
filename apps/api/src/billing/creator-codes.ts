import type { BillingProvider } from "@rakazo/adapter-kit";
import type { Creator, CreatorInput } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { isOwnerRole, isUniqueViolation } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";

/**
 * Monthly charges drift by hours, so the window closes a few days early: a customer who pays every
 * month then counts for exactly the agreed number of payments, never one more.
 */
const WINDOW_SLACK_MS = 4 * 86_400_000;
const RECENT_PAYOUTS = 12;

export type CreatorCodes = ReturnType<typeof createCreatorCodes>;

/**
 * Creators who earn a share of what the customers they bring pay, for a number of months from each
 * customer's first payment. An admin sends the money by hand; this only keeps the amounts.
 */
export function createCreatorCodes(deps: {
  prisma: PrismaClient;
  provider: Pick<BillingProvider, "listPlanPayments">;
  webOrigin: string;
}) {
  const { prisma, provider, webOrigin } = deps;

  /** Reads the customer's payments again; each invoice counts once, less what was refunded. */
  async function record(organizationId: string): Promise<void> {
    const customer = await prisma.creatorCustomer.findUnique({
      where: { organizationId },
      include: { creator: { select: { shareBps: true } } },
    });
    if (!customer || !provider.listPlanPayments) return;
    const account = await prisma.billingAccount.findUnique({
      where: { organizationId },
      select: { customerId: true },
    });
    if (!account) return;
    const payments = await provider.listPlanPayments(
      account.customerId,
      customer.firstPaidAt ?? new Date(0),
    );
    if (payments.length === 0) return;
    const firstPaidAt =
      customer.firstPaidAt ?? new Date(Math.min(...payments.map((p) => p.createdAt.getTime())));
    if (!customer.firstPaidAt)
      await prisma.creatorCustomer.updateMany({
        where: { organizationId, firstPaidAt: null },
        data: { firstPaidAt },
      });
    const closesAt = addMonths(firstPaidAt, customer.months).getTime() - WINDOW_SLACK_MS;
    const recorded = new Map(
      (await prisma.creatorEarning.findMany({ where: { organizationId } })).map((earning) => [
        earning.invoiceId,
        earning,
      ]),
    );
    for (const payment of payments) {
      if (payment.createdAt.getTime() >= closesAt) continue;
      const amountMinor = payment.reversed ? 0 : payment.amountCents;
      const earning = recorded.get(payment.invoiceId);
      if (!earning) {
        const { shareBps } = customer.creator;
        await prisma.creatorEarning.createMany({
          data: {
            invoiceId: payment.invoiceId,
            creatorId: customer.creatorId,
            organizationId,
            amountMinor,
            shareBps,
            shareMinor: share(amountMinor, shareBps),
            paidAt: payment.createdAt,
          },
          skipDuplicates: true,
        });
      } else if (earning.amountMinor !== amountMinor) {
        // A refund: the share agreed when it was paid still applies to what is left.
        await prisma.creatorEarning.update({
          where: { invoiceId: payment.invoiceId },
          data: { amountMinor, shareMinor: share(amountMinor, earning.shareBps) },
        });
      }
    }
  }

  return {
    record,

    /** Whether the code is a creator's. Counts only before the first payment; the first code stays. */
    async claim(organizationId: string, code: string): Promise<boolean> {
      const creator = await prisma.creatorCode.findUnique({
        where: { code: code.trim().toLowerCase() },
      });
      if (!creator?.active) return false;
      const account = await prisma.billingAccount.findUnique({
        where: { organizationId },
        select: { subscribedAt: true, paidAt: true },
      });
      if (account?.subscribedAt || account?.paidAt) return true;
      await prisma.creatorCustomer.createMany({
        data: { organizationId, creatorId: creator.id, months: creator.months },
        skipDuplicates: true,
      });
      return true;
    },

    async list(): Promise<Creator[]> {
      const [creators, customers, earned, paying, paid] = await Promise.all([
        prisma.creatorCode.findMany({
          orderBy: { createdAt: "asc" },
          include: { payouts: { orderBy: { createdAt: "desc" }, take: RECENT_PAYOUTS } },
        }),
        prisma.creatorCustomer.groupBy({ by: ["creatorId"], _count: { _all: true } }),
        prisma.creatorEarning.groupBy({ by: ["creatorId"], _sum: { shareMinor: true } }),
        prisma.creatorEarning.groupBy({
          by: ["creatorId", "organizationId"],
          where: { amountMinor: { gt: 0 } },
        }),
        prisma.creatorPayout.groupBy({ by: ["creatorId"], _sum: { amountMinor: true } }),
      ]);
      return creators.map((creator) => {
        const mine = <T extends { creatorId: string }>(rows: T[]) =>
          rows.filter((row) => row.creatorId === creator.id);
        const earnedMinor = mine(earned)[0]?._sum.shareMinor ?? 0;
        const paidMinor = mine(paid)[0]?._sum.amountMinor ?? 0;
        return {
          id: creator.id,
          code: creator.code,
          name: creator.name,
          percent: creator.shareBps / 100,
          months: creator.months,
          payoutNote: creator.payoutNote,
          active: creator.active,
          url: `${webOrigin}/sign-up?ref=${creator.code}`,
          customers: mine(customers)[0]?._count._all ?? 0,
          paying: mine(paying).length,
          earnedMinor,
          paidMinor,
          owedMinor: earnedMinor - paidMinor,
          payouts: creator.payouts.map((payout) => ({
            id: payout.id,
            amountMinor: payout.amountMinor,
            createdAt: payout.createdAt.toISOString(),
          })),
        };
      });
    },

    /** New terms reach later payments and customers; what was earned stays as it was. */
    async save(input: CreatorInput): Promise<void> {
      const { id, percent, ...terms } = input;
      const data = { ...terms, shareBps: Math.round(percent * 100) };
      try {
        if (!id) await prisma.creatorCode.create({ data });
        else if ((await prisma.creatorCode.updateMany({ where: { id }, data })).count === 0)
          throw new ClientError("NOT_FOUND", "Creator not found");
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw new ClientError("CONFLICT", "Another creator already uses this code");
      }
    },

    /** For someone who joined without the link; payments they already made count too. */
    async attach(creatorId: string, email: string): Promise<void> {
      const creator = await prisma.creatorCode.findUnique({ where: { id: creatorId } });
      if (!creator) throw new ClientError("NOT_FOUND", "Creator not found");
      const memberships = await prisma.member.findMany({
        where: { user: { email: { equals: email, mode: "insensitive" } } },
        orderBy: { createdAt: "asc" },
        select: { organizationId: true, role: true },
      });
      const owned = memberships.find((member) => isOwnerRole(member.role));
      if (!owned) throw new ClientError("NOT_FOUND", "No account uses this email");
      const { organizationId } = owned;
      const added = await prisma.creatorCustomer.createMany({
        data: { organizationId, creatorId, months: creator.months },
        skipDuplicates: true,
      });
      if (added.count === 0)
        throw new ClientError("CONFLICT", "This customer already belongs to a creator");
      await bestEffort("creator earnings of an added customer", record(organizationId));
    },

    /** `amountMinor` is what the admin saw and sent, so a double press or a change records nothing. */
    async markPaid(creatorId: string, amountMinor: number, userId: string): Promise<void> {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM creator_codes WHERE id = ${creatorId} FOR UPDATE`;
        const earned = await tx.creatorEarning.aggregate({
          where: { creatorId },
          _sum: { shareMinor: true },
        });
        const paid = await tx.creatorPayout.aggregate({
          where: { creatorId },
          _sum: { amountMinor: true },
        });
        if ((earned._sum.shareMinor ?? 0) - (paid._sum.amountMinor ?? 0) !== amountMinor)
          throw new ClientError("CONFLICT", "The amount owed changed. Check it and try again.");
        await tx.creatorPayout.create({ data: { creatorId, amountMinor, createdById: userId } });
      });
    },
  };
}

function share(amountMinor: number, shareBps: number): number {
  return Math.floor((amountMinor * shareBps) / 10_000);
}

/** The same day `months` later, or that month's last day. */
function addMonths(from: Date, months: number): Date {
  const to = new Date(from);
  to.setUTCDate(1);
  to.setUTCMonth(to.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
  to.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return to;
}
