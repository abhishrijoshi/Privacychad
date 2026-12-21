import { describe, expect, it } from "vitest";
import { assertStripeOff } from "./provider.js";

const none = {
  stripeSecretKey: undefined,
  stripeWebhookSecret: undefined,
  stripePriceId: undefined,
};

describe("Stripe is switched off in privacychad", () => {
  it("starts with no Stripe setting", () => {
    expect(() => assertStripeOff(none)).not.toThrow();
  });

  it("refuses to start with any Stripe setting", () => {
    for (const set of [
      { stripeSecretKey: "sk_test_x" },
      { stripeWebhookSecret: "whsec_x" },
      { stripePriceId: "price_x" },
    ]) {
      expect(() => assertStripeOff({ ...none, ...set })).toThrow(/Razorpay only/);
    }
  });
});
