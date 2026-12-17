import { describe, expect, it } from "vitest";
import { firstChange, partName } from "./cache-diff.js";

describe("firstChange", () => {
  it("ignores growth at the end and names the first part that differs", () => {
    expect(firstChange(["t", "s", "a"], ["t", "s", "a", "b"])).toBeUndefined();
    expect(partName(firstChange(["t", "s", "a"], ["t", "s2", "a"]))).toBe("system");
    expect(partName(firstChange(["t", "s", "a", "b"], ["t", "s", "a2", "b"]))).toBe("message 0");
    expect(partName(firstChange(["t", "s", "a", "b"], ["t", "s", "a"]))).toBe("message 1");
  });
});
