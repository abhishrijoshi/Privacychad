import type { BillingProvider } from "@rakazo/adapter-kit";
import type { Actor, BillingStatus } from "@rakazo/contracts";
import { BYOK_TIERS } from "@rakazo/contracts";
import type { FreeTrialRules, PrismaClient } from "@rakazo/db";
import {
  endFreeTrial,
  FREE_TRIAL_TIER,
  freeTrialState,
  keepFreeTrialUse,
  organizationForMember,
  runAsSystem,
  startFreeTrial,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { BillingService } from "./billing-service.js";

/**
 * Adds a free trial that needs no card, for a provider that sells own-key plans but cannot run a
 * trial itself. It starts when a person's AI is connected, and ends after its days or its computer
 * hours, whichever comes first. A paid plan never reads or changes it.
 */
export function withFreeTrial(
  service: BillingService,
  deps: FreeTrialRules & { prisma: PrismaClient; provider: BillingProvider },
): BillingService {
  const { prisma, provider } = deps;
  if (
    !service.modelCreditsEnabled ||
    provider.describe().capabilities.trials ||
    BYOK_TIERS.standard.monthlyPriceCents === null
  )
    return service;

  const asSystem = <T>(work: () => Promise<T>) => runAsSystem("an organization's free trial", work);

  async function settle(actor: Actor, status: BillingStatus): Promise<BillingStatus> {
    const running =
      status.funding === "byok" &&
      status.byokTier === FREE_TRIAL_TIER &&
      Boolean(status.byokFreeUntil);
    if (status.access && !running) return status;
    const found = await organizationForMember(prisma, actor);
    if (!found) return status;
    const { organizationId } = found;
    if (running) {
      if (status.computerHoursLeft !== 0 || !(await endFreeTrial(prisma, organizationId)))
        return shown(status, "active");
      return shown(await service.status(actor), "ended");
    }
    const state = await freeTrialState(prisma, organizationId, deps);
    if (state !== "connected") return state ? shown(status, state) : status;
    // A request that lost the race still finds the trial the winner started.
    await startFreeTrial(prisma, organizationId, status.trialDays, deps);
    const started = await service.status(actor);
    return started.access && started.byokTier === FREE_TRIAL_TIER
      ? shown(started, "active")
      : started;
  }

  async function status(actor: Actor) {
    const current = await service.status(actor);
    return asSystem(() => settle(actor, current));
  }

  return {
    ...service,
    status,
    async startFreeTrial(actor) {
      await status(actor);
    },
    async cancelForDeletedUser(userId) {
      await asSystem(() => keepFreeTrialUse(prisma, userId, deps));
      await service.cancelForDeletedUser(userId);
    },
  };
}

/** The trial is free, so the price shown beside it is the plan's that follows. */
function shown(
  status: BillingStatus,
  freeTrial: NonNullable<BillingStatus["freeTrial"]>,
): BillingStatus {
  return {
    ...status,
    freeTrial,
    // Its words are for people whose earlier free period ended when the app became paid.
    freePeriodEnded: undefined,
    byokPriceCents: BYOK_TIERS.standard.monthlyPriceCents,
    // Nothing is bought yet, so the person goes on to connect their AI. Bots wait for the start.
    ...(freeTrial === "ready" && { access: true }),
  };
}

/** A connection is saved whatever happens here; the next billing status starts a missed trial. */
export async function startFreeTrialAfterConnect(
  billing: BillingService | undefined,
  actor: Actor,
): Promise<void> {
  if (billing?.startFreeTrial)
    await bestEffort("start the free trial", billing.startFreeTrial(actor));
}
