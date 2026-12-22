import { describe, expect, it } from "vitest";
import { priceStepPaysOff, tokenScale } from "./price-step.js";

/** Claude Haiku 5.5: every rate is five times as high past 100,000 prompt tokens. */
const haiku = {
  input: 0.1,
  output: 0.5,
  cacheRead: 0.01,
  cacheWrite: 0.125,
  tiers: [
    { inputTokensAbove: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
  ],
};
/** A model whose rates only double, and only past 272,000. */
const doubling = {
  input: 8,
  output: 40,
  cacheRead: 0.4,
  cacheWrite: 10,
  tiers: [{ inputTokensAbove: 272_000, input: 16, output: 60, cacheRead: 0.8, cacheWrite: 20 }],
};

describe("priceStepPaysOff", () => {
  it("trims a transcript about to pass the step", () => {
    expect(priceStepPaysOff(haiku, 96_000, 40_000, 25_000, 1)).toBe(true);
    expect(priceStepPaysOff(haiku, 90_000, 40_000, 25_000, 1)).toBe(false);
  });

  it("leaves a transcript that a trim cannot get well below the step", () => {
    expect(priceStepPaysOff(haiku, 130_000, 90_000, 25_000, 1)).toBe(false);
  });

  it("does nothing for a model with one price, or an unknown one", () => {
    expect(priceStepPaysOff({ ...haiku, tiers: undefined }, 500_000, 40_000, 0, 1)).toBe(false);
    expect(priceStepPaysOff(undefined, 500_000, 40_000, 0, 1)).toBe(false);
  });

  it("does not trim when writing the cache again costs more than a few calls save", () => {
    expect(priceStepPaysOff(doubling, 270_000, 200_000, 180_000, 1)).toBe(false);
    // With no warm cache, everything is written either way.
    expect(priceStepPaysOff(doubling, 270_000, 200_000, 0, 1)).toBe(true);
  });

  it("counts tokens the way the provider does", () => {
    expect(priceStepPaysOff(haiku, 80_000, 40_000, 25_000, 1.25)).toBe(true);
    expect(priceStepPaysOff(haiku, 100_000, 40_000, 25_000, 0.9)).toBe(false);
  });
});

describe("tokenScale", () => {
  it("compares the whole prompt, cached part included, with its estimate", () => {
    expect(tokenScale({ inputTokens: 10, cacheReadTokens: 100, cacheWriteTokens: 15 }, 100)).toBe(
      1.25,
    );
  });

  it("learns nothing from a missing or implausible count", () => {
    expect(tokenScale({ inputTokens: 110 }, 100)).toBeUndefined();
    expect(tokenScale({ inputTokens: null, cacheReadTokens: 5 }, 100)).toBeUndefined();
    expect(tokenScale({ inputTokens: 0, cacheReadTokens: 0 }, 100)).toBeUndefined();
    expect(tokenScale({ inputTokens: 1_000, cacheReadTokens: 900 }, 50_000)).toBeUndefined();
    expect(tokenScale({ inputTokens: 5, cacheReadTokens: 5 }, 0)).toBeUndefined();
  });
});
