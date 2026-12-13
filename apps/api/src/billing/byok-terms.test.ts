import { describe, expect, it } from "vitest";
import { byokTierOffers } from "./byok-terms.js";

describe("byokTierOffers", () => {
  it("keeps the once-only tier on offer until a plan is paid for", () => {
    const tiers = (paidAt: Date | null) =>
      byokTierOffers(false, undefined, { paidAt }).map((offer) => offer.tier);
    // A checkout that failed or was abandoned leaves the account unpaid.
    expect(tiers(null)).toContain("trial");
    expect(tiers(new Date())).not.toContain("trial");
    expect(tiers(new Date())).toContain("standard");
  });
});
