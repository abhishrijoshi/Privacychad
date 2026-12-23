import type { CalendarEntry, Routine, Ticket } from "@rakazo/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localDateKey } from "../calendar/local-day.js";
import {
  buildHomeCalendar,
  homeMonth,
  homeMonthWeeks,
  homeRoutineEntries,
  homeStepMonth,
} from "./home-calendar.js";
import type { HomeTask } from "./home-tasks.js";

// Clocks there go forward on March 8 and back on November 1, 2026.
beforeEach(() => {
  vi.stubEnv("TZ", "America/New_York");
});

const entry = (over: Partial<CalendarEntry>): CalendarEntry => ({
  id: "rec:1",
  source: "collection",
  title: "Entry",
  startsAt: new Date(2026, 2, 8, 9).toISOString(),
  endsAt: null,
  allDay: false,
  status: "planned",
  notes: null,
  editable: true,
  collectionId: null,
  recordId: "1",
  routineId: null,
  botId: null,
  meetingSessionId: null,
  ...over,
});
const ticket = (over: Partial<Ticket>) =>
  ({
    id: "t1",
    title: "Finished",
    status: "done",
    assigneeBotId: "bot",
    completedAt: new Date(2026, 2, 7, 23, 30).toISOString(),
    ...over,
  }) as Ticket;
const task = (key: string) => ({ key, title: key, botId: "bot" }) as HomeTask;
const march = () => homeMonth(new Date(2026, 2, 8));
const build = (input: Partial<Parameters<typeof buildHomeCalendar>[0]>) =>
  buildHomeCalendar({
    days: march().days,
    entries: [],
    tasks: { needsYou: [], working: [] },
    tickets: [],
    today: new Date(2026, 2, 8, 12),
    ...input,
  });

describe("the month", () => {
  it("has only the weeks it touches, from the locale's first day", () => {
    const numbers = (day: Date, first: number) =>
      homeMonthWeeks(day, first).map((week) => week.map((date) => date?.getDate() ?? 0));
    expect(numbers(new Date(2026, 11, 23), 1)).toEqual([
      [0, 1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11, 12, 13],
      [14, 15, 16, 17, 18, 19, 20],
      [21, 22, 23, 24, 25, 26, 27],
      [28, 29, 30, 31, 0, 0, 0],
    ]);
    expect(numbers(new Date(2026, 1, 1), 0)).toHaveLength(4);
    expect(numbers(new Date(2026, 7, 31), 0)).toHaveLength(6);
  });

  it("covers whole local days across a clock change", () => {
    const { days, from, to } = march();
    expect(days).toHaveLength(31);
    // One hour short: the month that loses an hour.
    expect(Date.parse(to) - Date.parse(from)).toBe((31 * 24 - 1) * 3_600_000);
  });

  it("steps to today in its own month and the first elsewhere", () => {
    const today = new Date(2026, 0, 31, 18);
    expect(localDateKey(homeStepMonth(today, 1, today))).toBe("2026-02-01");
    expect(localDateKey(homeStepMonth(today, -1, today))).toBe("2025-12-01");
    expect(localDateKey(homeStepMonth(new Date(2026, 1, 20), -1, today))).toBe("2026-01-31");
  });
});

describe("a day's list", () => {
  it("puts what needs an answer first and what is finished last", () => {
    const day = build({
      tasks: { needsYou: [task("ask")], working: [task("work")] },
      entries: [
        entry({ id: "late", startsAt: new Date(2026, 2, 8, 19).toISOString() }),
        entry({ id: "routine", source: "routine", status: null }),
        entry({ id: "ticked", status: "done", startsAt: new Date(2026, 2, 8, 1).toISOString() }),
        entry({ id: "called-off", status: "cancelled" }),
        entry({ id: "all-day", allDay: true, startsAt: new Date(2026, 2, 8).toISOString() }),
      ],
    }).get("2026-03-08")!;
    expect(day.map(({ key, kind }) => [key, kind])).toEqual([
      ["ask", "needs_you"],
      ["work", "working"],
      ["all-day", "calendar"],
      ["routine", "task"],
      ["late", "calendar"],
      ["ticked", "done"],
    ]);
  });

  it("shows waiting and working tasks on no other month", () => {
    const result = build({
      today: new Date(2026, 3, 1),
      tasks: { needsYou: [task("ask")], working: [] },
    });
    expect(result.size).toBe(0);
  });

  it("puts a finished task on the local day it was finished", () => {
    const result = build({
      tickets: [
        ticket({}),
        ticket({ id: "open", status: "doing", completedAt: null }),
        ticket({ id: "archived", archivedAt: "2026-03-07T00:00:00.000Z" }),
      ],
    });
    expect([...result].map(([day, items]) => [day, items.map((item) => item.key)])).toEqual([
      ["2026-03-07", ["ticket:t1"]],
    ]);
  });

  it("says when a longer entry starts, runs through and ends", () => {
    const startsAt = new Date(2026, 2, 7, 22).toISOString();
    const endsAt = new Date(2026, 2, 9, 2).toISOString();
    const result = build({ entries: [entry({ startsAt, endsAt })] });
    expect([...result].map(([day, items]) => [day, items[0]!.time])).toEqual([
      ["2026-03-07", { type: "at", at: startsAt }],
      ["2026-03-08", { type: "all_day" }],
      ["2026-03-09", { type: "until", at: endsAt }],
    ]);
  });
});

it("keeps a daily routine at its own hour on both sides of a clock change", () => {
  const routine = {
    id: "r",
    botId: "bot",
    name: "Morning post",
    crons: ["0 9 * * *"],
    timezone: "America/New_York",
    active: true,
    nextRunAt: null,
    endsAt: null,
    createdAt: new Date(2026, 2, 6).toISOString(),
  } as unknown as Routine;
  const entries = homeRoutineEntries([routine], march());
  expect(entries).toHaveLength(26);
  expect(entries.slice(0, 3).map((item) => item.startsAt)).toEqual([
    "2026-03-06T14:00:00.000Z",
    "2026-03-07T14:00:00.000Z",
    "2026-03-08T13:00:00.000Z",
  ]);
  expect(homeRoutineEntries([{ ...routine, active: false }], march())).toEqual([]);
});
