import type { CalendarEntry, Routine, Ticket } from "@rakazo/contracts";
import { addDaysLocal, entryDayKeys, localDateKey } from "../calendar/local-day.js";
import { calendarOccurrences } from "../calendar/occurrences.js";
import type { HomeTask, HomeTasks } from "./home-tasks.js";

/** `task` is a routine an agent will do that day; `calendar` is the person's own entry. */
export type HomeCalendarKind = "needs_you" | "working" | "task" | "calendar" | "done";

/** `until` is the last day of something that began on an earlier one. */
export type HomeCalendarTime = { type: "all_day" } | { type: "at" | "until"; at: string };

export type HomeCalendarItem = {
  /** Unique within its day. */
  key: string;
  kind: HomeCalendarKind;
  title: string;
  /** Null for a task that has no hour, such as one that waits for an answer now. */
  time: HomeCalendarTime | null;
  botId: string | null;
  entry: CalendarEntry | null;
  task: HomeTask | null;
};

/** The weeks a month touches, each seven long. Days of the months around it are null. */
export function homeMonthWeeks(day: Date, weekStartsOn: number): (Date | null)[][] {
  const first = addDaysLocal(day, 1 - day.getDate());
  const start = addDaysLocal(first, -((first.getDay() - weekStartsOn + 7) % 7));
  const weeks: (Date | null)[][] = [];
  for (let offset = 0; ; offset += 7) {
    const week = Array.from({ length: 7 }, (_, index) => {
      const date = addDaysLocal(start, offset + index);
      return date.getMonth() === first.getMonth() ? date : null;
    });
    if (week.every((date) => date === null)) return weeks;
    weeks.push(week);
  }
}

/** Every day of the month, and the stretch of time it covers for `calendar/range`. */
export function homeMonth(day: Date): { days: Date[]; from: string; to: string } {
  const first = addDaysLocal(day, 1 - day.getDate());
  const days: Date[] = [];
  for (let date = first; date.getMonth() === first.getMonth(); date = addDaysLocal(date, 1))
    days.push(date);
  return { days, from: first.toISOString(), to: addDaysLocal(days.at(-1)!, 1).toISOString() };
}

/** The day to show after stepping `months` away: today in its own month, else the first. */
export function homeStepMonth(day: Date, months: number, today: Date): Date {
  const first = addDaysLocal(day, 1 - day.getDate());
  first.setMonth(first.getMonth() + months);
  return first.getFullYear() === today.getFullYear() && first.getMonth() === today.getMonth()
    ? addDaysLocal(today, 0)
    : first;
}

/**
 * Routine runs as calendar entries, under the server calendar's own rule, for an account whose
 * calendar is off.
 */
export function homeRoutineEntries(
  routines: readonly Routine[],
  range: { from: string; to: string },
): CalendarEntry[] {
  const date = (value: string | null) => (value ? new Date(value) : null);
  return routines.flatMap((routine) =>
    calendarOccurrences(
      {
        ...routine,
        nextRunAt: date(routine.nextRunAt),
        endsAt: date(routine.endsAt),
        createdAt: date(routine.createdAt),
      },
      new Date(range.from),
      new Date(range.to),
    ).map(
      ({ startsAt }): CalendarEntry => ({
        id: `routine:${routine.id}:${startsAt.toISOString()}`,
        source: "routine",
        title: routine.name,
        startsAt: startsAt.toISOString(),
        endsAt: null,
        allDay: false,
        status: null,
        notes: null,
        editable: false,
        collectionId: null,
        recordId: null,
        routineId: routine.id,
        botId: routine.botId,
        meetingSessionId: null,
      }),
    ),
  );
}

function entryTime(entry: CalendarEntry, day: string): HomeCalendarTime {
  if (entry.allDay) return { type: "all_day" };
  if (day === localDateKey(new Date(entry.startsAt))) return { type: "at", at: entry.startsAt };
  return entry.endsAt && day === localDateKey(new Date(entry.endsAt))
    ? { type: "until", at: entry.endsAt }
    : { type: "all_day" };
}

const KIND_ORDER: Record<HomeCalendarKind, number> = {
  needs_you: 0,
  working: 1,
  task: 2,
  calendar: 2,
  done: 3,
};
const hour = (time: HomeCalendarTime | null) =>
  time?.type === "at" ? Date.parse(time.at) : time?.type === "until" ? 0 : -1;

/**
 * What each of `days` holds, by its `localDateKey`; a day with nothing has no key. Tasks that wait
 * or work belong to today, and a finished task to the day it was finished.
 */
export function buildHomeCalendar({
  days,
  entries,
  tasks,
  tickets,
  today,
}: {
  /** In order, without gaps. */
  days: readonly Date[];
  entries: readonly CalendarEntry[];
  tasks: Pick<HomeTasks, "needsYou" | "working">;
  tickets: readonly Ticket[];
  today: Date;
}): Map<string, HomeCalendarItem[]> {
  const result = new Map<string, HomeCalendarItem[]>();
  const shown = new Set(days.map(localDateKey));
  const add = (day: string, item: HomeCalendarItem) => {
    if (!shown.has(day)) return;
    const items = result.get(day);
    if (items) items.push(item);
    else result.set(day, [item]);
  };
  const todayKey = localDateKey(today);
  for (const kind of ["needs_you", "working"] as const)
    for (const task of kind === "working" ? tasks.working : tasks.needsYou)
      add(todayKey, {
        key: task.key,
        kind,
        title: task.title,
        time: null,
        botId: task.botId,
        entry: null,
        task,
      });
  for (const entry of entries) {
    if (entry.status === "cancelled") continue;
    for (const day of entryDayKeys(entry.startsAt, entry.endsAt, days))
      add(day, {
        key: entry.id,
        kind: entry.status === "done" ? "done" : entry.source === "routine" ? "task" : "calendar",
        title: entry.title,
        time: entryTime(entry, day),
        botId: entry.botId,
        entry,
        task: null,
      });
  }
  for (const ticket of tickets) {
    if (ticket.archivedAt || !ticket.completedAt) continue;
    if (ticket.status !== "done" && ticket.status !== "closed") continue;
    add(localDateKey(new Date(ticket.completedAt)), {
      key: `ticket:${ticket.id}`,
      kind: "done",
      title: ticket.title,
      time: { type: "at", at: ticket.completedAt },
      botId: ticket.assigneeBotId,
      entry: null,
      task: null,
    });
  }
  for (const items of result.values())
    items.sort(
      (left, right) =>
        KIND_ORDER[left.kind] - KIND_ORDER[right.kind] || hour(left.time) - hour(right.time),
    );
  return result;
}
