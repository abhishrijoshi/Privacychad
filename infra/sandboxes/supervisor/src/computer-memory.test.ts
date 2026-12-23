import { expect, it } from "vitest";
import { memoryAtLimit, outOfMemoryAnswer } from "./computer-memory.js";

it("counts a computer as full only when its memory, less idle file cache, nears the limit", () => {
  const limit = 2 * 1024 ** 3;
  expect(memoryAtLimit({ usage: limit - 44 * 1024, limit, stats: {} })).toEqual({
    usedBytes: limit - 44 * 1024,
    limitBytes: limit,
  });
  expect(memoryAtLimit({ usage: limit, limit, stats: { total_inactive_file: limit / 2 } })).toBe(
    undefined,
  );
  // No limit reported, or no reading at all.
  expect(memoryAtLimit({ usage: limit, limit: 0 })).toBe(undefined);
  expect(memoryAtLimit(undefined)).toBe(undefined);
});

it("marks a step that may have run as uncertain, and one that never started as settled", () => {
  const full = { usedBytes: 2 * 1024 ** 3, limitBytes: 2 * 1024 ** 3 };
  expect(outOfMemoryAnswer(full, "act", true)).toMatchObject({ uncertain: true });
  expect(outOfMemoryAnswer(full, "act", false)).toMatchObject({ uncertain: false });
  expect(outOfMemoryAnswer(full, "act", false).error).toContain("nothing was done");
  expect(outOfMemoryAnswer(full, "snapshot", true)).toMatchObject({ uncertain: false });
});
