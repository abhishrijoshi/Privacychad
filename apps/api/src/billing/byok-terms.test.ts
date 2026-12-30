import { describe, expect, it } from "vitest";
import { byokTierOffers } from "./byok-terms.js";

describe("byokTierOffers", () => {
  it("no longer sells the small paid first month", () => {
    const tiers = byokTierOffers(false).map((offer) => offer.tier);
    expect(tiers).toEqual(["standard", "pro", "max", "ultra"]);
  });
});
