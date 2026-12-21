import type { BillingProvider } from "@rakazo/adapter-kit";
import { RazorpayBillingProvider, razorpayBillingConfigFromEnv } from "@rakazo/adapters";
import { assertStripeOff } from "../../billing/provider.js";
import type { AppEnv } from "../../env.js";

/** privacychad's admin commands bill through Razorpay, the one provider it runs. */
export function adminBillingProvider(env: AppEnv): BillingProvider | undefined {
  assertStripeOff(env);
  const config = razorpayBillingConfigFromEnv(process.env, env.webOrigin);
  return config ? new RazorpayBillingProvider(config) : undefined;
}
