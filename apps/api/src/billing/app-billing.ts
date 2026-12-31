import type { BillingProvider, JobPublisher } from "@rakazo/adapter-kit";
import type { LifecycleEmailKind } from "@rakazo/contracts";
import { lifecycleEmailScheduler } from "../email/lifecycle-email.js";
import type { AppEnv } from "../env.js";
import { createBillingService } from "./billing.js";
import type { BillingService } from "./billing-service.js";
import { withFreeTrial } from "./free-trial.js";

type BillingDeps = Omit<
  Parameters<typeof createBillingService>[0],
  "provider" | "webOrigin" | "scheduleLifecycleEmail"
> & {
  provider: BillingProvider | undefined;
  jobs: Pick<JobPublisher, "enqueue">;
  lifecycleEmailKinds: readonly LifecycleEmailKind[];
  /** Whether the server can send the mail that confirms an address. */
  sendsEmail: boolean;
};

/** The billing the app runs, or none without a configured provider. */
export function appBilling(
  env: Pick<AppEnv, "webOrigin" | "authUrl" | "authSecret">,
  { provider, jobs, lifecycleEmailKinds, sendsEmail, ...deps }: BillingDeps,
): BillingService | undefined {
  if (!provider) return undefined;
  const { prisma } = deps;
  const service = createBillingService({
    ...deps,
    provider,
    webOrigin: env.webOrigin,
    scheduleLifecycleEmail:
      lifecycleEmailKinds.length > 0
        ? lifecycleEmailScheduler({
            kinds: lifecycleEmailKinds,
            prisma,
            jobs,
            webOrigin: env.webOrigin,
            origin: env.authUrl,
            secret: env.authSecret,
          })
        : undefined,
  });
  return withFreeTrial(service, {
    prisma,
    provider,
    secret: env.authSecret,
    verifyEmail: sendsEmail,
  });
}
