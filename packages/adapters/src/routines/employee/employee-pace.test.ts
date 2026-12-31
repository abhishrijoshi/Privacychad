import { describe, expect, it } from "vitest";
import {
  employeeHeldUntil,
  employeeMinute,
  employeeReviewCrons,
  employeeStartTime,
  employeeWorkCrons,
} from "./employee-pace.js";

const timezone = "Asia/Kolkata";
const calm = { nonstop: false };
const nonstop = { nonstop: true };
const morning = new Date("2027-03-02T01:30:00.000Z"); // 7:00 in India
const day = new Date("2027-03-02T06:00:00.000Z");
const night = new Date("2027-03-01T18:10:00.000Z"); // 23:40 in India

describe("employee pace", () => {
  it("moves a start at night to the morning, unless nonstop", () => {
    expect(employeeStartTime(night, timezone, calm)).toEqual(morning);
    expect(employeeStartTime(morning, timezone, calm)).toEqual(morning);
    expect(employeeStartTime(day, timezone, calm)).toEqual(day);
    expect(employeeStartTime(night, timezone, nonstop)).toEqual(night);
  });

  it("holds a session until an hour after the last one", () => {
    const held = (lastEndedAt: Date | null, pace = calm, now = day) =>
      employeeHeldUntil({ pace, timezone, now, lastEndedAt });
    const ago = (minutes: number) => new Date(day.getTime() - minutes * 60_000);
    expect(held(null)).toBeNull();
    expect(held(ago(60))).toBeNull();
    expect(held(ago(59))).toBeNull();
    expect(held(ago(20))).toEqual(new Date(day.getTime() + 40 * 60_000));
    expect(held(ago(20), nonstop)).toBeNull();
    expect(held(null, calm, night)).toEqual(morning);
  });

  it("schedules by day, or day and night", () => {
    expect(employeeWorkCrons(53, calm)).toEqual(["53 7-22 * * *"]);
    expect(employeeWorkCrons(53, nonstop)).toEqual(["13,33,53 * * * *"]);
    expect(employeeReviewCrons(5, calm)).toEqual(["5 7,13,19 * * *"]);
    expect(employeeReviewCrons(5, nonstop)).toEqual(["5 */6 * * *"]);
    expect(employeeMinute(["13,33,53 * * * *"])).toBe(13);
  });
});
