import type { BillingProvider } from "@rakazo/adapter-kit";
import { BillingEmulator, configuredBillingProviders } from "@rakazo/adapters";
import { isLocalhostOrLoopbackIp } from "@rakazo/contracts";
import type { AppEnv } from "../env.js";

function localBillingProvider(env: AppEnv) {
  if (!env.billingEmulator) return undefined;
  if (!isLocalhostOrLoopbackIp(env.apiHost)) {
    throw new Error("BILLING_EMULATOR requires API_HOST to be a loopback host");
  }
  return new BillingEmulator({ modelCredits: true });
}

/**
 * privacychad bills plans in rupees through Razorpay, and Stripe would charge them as US cents. The
 * Stripe code stays so upstream changes merge cleanly, but a server with any Stripe setting refuses
 * to start rather than bill through it.
 */
export function assertStripeOff(
  env: Pick<AppEnv, "stripeSecretKey" | "stripeWebhookSecret" | "stripePriceId">,
) {
  if (env.stripeSecretKey || env.stripeWebhookSecret || env.stripePriceId) {
    throw new Error(
      "privacychad bills through Razorpay only: remove STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_ID",
    );
  }
}

export function billingProviders(env: AppEnv, billingOverride?: BillingProvider) {
  const { stores, web } = configuredBillingProviders(env);
  return { stores, billingProvider: billingOverride ?? web ?? localBillingProvider(env) };
}
