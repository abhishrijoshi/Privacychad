import { expect, it } from "vitest";
import { foldsBesideRail, homeRailWidth, todayColumns } from "./wide-layout";

it("puts Today and Review beside each other wherever both fit at their narrowest", () => {
  const columns = (window: number) => todayColumns(window - homeRailWidth(window), null);
  // A tablet on its side, as drawn.
  expect(columns(1180)).toEqual({ today: 424, gap: 0, review: true });
  // The same tablets upright.
  for (const window of [752, 800, 820, 840]) {
    const { today, review } = columns(window);
    expect(review, String(window)).toBe(true);
    expect(today).toBeGreaterThanOrEqual(320);
    expect(window - homeRailWidth(window) - today).toBeGreaterThanOrEqual(360);
  }
  // An unfolded phone keeps the rail and one roomy column.
  expect(columns(673)).toEqual({ today: 601, gap: 0, review: false });
});

it("keeps a hinge between the list and Review on either reading side", () => {
  const hinge = { x: 442, y: 0, width: 20, height: 900 };
  const [ltr] = foldsBesideRail([hinge], 904, 104, false);
  expect(todayColumns(800, { start: ltr!.x, gap: ltr!.width })).toEqual({
    today: 442 - 104,
    gap: 20,
    review: true,
  });
  const [rtl] = foldsBesideRail([{ ...hinge, x: 500 }], 1000, 104, true);
  expect(rtl!.x).toBe(1000 - 520 - 104);
});
