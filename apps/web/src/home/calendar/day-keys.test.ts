import { localDateKey } from "@rakazo/core";
import { expect, it } from "vitest";
import { dayForKey } from "./day-keys";

const day = new Date(2026, 11, 23);
const moved = (key: string, options = { weekStartsOn: 1, rtl: false }) => {
  const next = dayForKey(key, day, { ...options, today: day });
  return next && localDateKey(next);
};

it("follows the reading direction and the week's first day", () => {
  expect(moved("ArrowRight")).toBe("2026-12-24");
  expect(moved("ArrowRight", { weekStartsOn: 1, rtl: true })).toBe("2026-12-22");
  expect(moved("Home")).toBe("2026-12-21");
  expect(moved("End", { weekStartsOn: 0, rtl: false })).toBe("2026-12-26");
  expect(moved("PageDown")).toBe("2027-01-01");
  expect(moved("Tab")).toBeNull();
});
