import { describe, expect, it } from "vitest";
import { PseudonymMap } from "./pseudonymize.js";
import { describeSwaps, showSwaps, swapList } from "./swap-display.js";

describe("describeSwaps", () => {
  it("lists each swap with the real value masked and the fake in full", () => {
    const map = new PseudonymMap("redact");
    const used = new Set<string>();
    map.pseudonymize(
      "mail alice@acme.com, PAN ABCPE1234F, key ghp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789",
      undefined,
      used,
    );
    const swaps = swapList(used, map);
    expect(swaps.map(({ kind }) => kind)).toEqual(["email", "pan", "secret"]);
    const shown = describeSwaps("xai/grok", swaps);
    expect(shown).toContain("[privacy] xai/grok: 3 swapped");
    expect(shown).toMatch(/email\s+al•+om → arlo\.fenwick1@example\.com/);
    expect(shown).toMatch(/pan\s+AB•+4F → ZZZPZ0001Z/);
    expect(shown).toMatch(/secret\s+ghp_…6789 → ghp_FAKE/);
    expect(shown).not.toMatch(/alice|acme|ABCPE1234F|AbCdEf/);
  });

  it("says when nothing was swapped", () => {
    expect(describeSwaps("xai/grok", [])).toBe("[privacy] xai/grok: nothing swapped\n");
  });
});

describe("showSwaps", () => {
  it("is off unless set to true", () => {
    expect(showSwaps({})).toBe(false);
    expect(showSwaps({ PRIVACY_SHOW_SWAPS: "true" })).toBe(true);
    expect(() => showSwaps({ PRIVACY_SHOW_SWAPS: "yes" })).toThrow(/true or false/);
  });
});
