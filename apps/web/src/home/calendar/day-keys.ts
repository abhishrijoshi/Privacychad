import { addDaysLocal, homeStepMonth } from "@rakazo/core";

/** Where a key moves to in a month grid, or null when it is not one of the grid's keys. */
export function dayForKey(
  key: string,
  day: Date,
  { weekStartsOn, rtl, today }: { weekStartsOn: number; rtl: boolean; today: Date },
): Date | null {
  const column = (day.getDay() - weekStartsOn + 7) % 7;
  switch (key) {
    case "ArrowLeft":
      return addDaysLocal(day, rtl ? 1 : -1);
    case "ArrowRight":
      return addDaysLocal(day, rtl ? -1 : 1);
    case "ArrowUp":
      return addDaysLocal(day, -7);
    case "ArrowDown":
      return addDaysLocal(day, 7);
    case "Home":
      return addDaysLocal(day, -column);
    case "End":
      return addDaysLocal(day, 6 - column);
    case "PageUp":
      return homeStepMonth(day, -1, today);
    case "PageDown":
      return homeStepMonth(day, 1, today);
    default:
      return null;
  }
}
