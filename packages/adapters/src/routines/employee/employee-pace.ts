import { randomInt } from "node:crypto";
import { nextCronDateAcross } from "@rakazo/core";

const MINUTE_MS = 60_000;
/** Minutes from one work session to the next, unless its owner chose nonstop. */
export const EMPLOYEE_CALM_REST_MINUTES = 60;
/** No session starts from this hour on, in the owner's time zone, until the other. */
const NIGHT_FROM = 23;
const NIGHT_UNTIL = 7;
/** A session's end is saved a moment before and after its rest is set. */
const REST_SLACK_MS = 2 * MINUTE_MS;

type Pace = { nonstop: boolean };

function atNight(at: Date, timezone: string): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(at),
  );
  return hour >= NIGHT_FROM || hour < NIGHT_UNTIL;
}

/** This time, or the next morning's start when it falls in a night the agent rests. */
export function employeeStartTime(at: Date, timezone: string, { nonstop }: Pace): Date {
  if (nonstop || !atNight(at, timezone)) return at;
  return nextCronDateAcross([`0 ${NIGHT_UNTIL} * * *`], at, timezone) ?? at;
}

/** Until when a session has to wait, or null when it may start now. */
export function employeeHeldUntil(input: {
  pace: Pace;
  timezone: string;
  now: Date;
  /** When its last session stopped working, for a session that has to rest first. */
  lastEndedAt: Date | null;
}): Date | null {
  const { pace, timezone, now, lastEndedAt } = input;
  if (pace.nonstop) return null;
  const rested = lastEndedAt
    ? new Date(lastEndedAt.getTime() + EMPLOYEE_CALM_REST_MINUTES * MINUTE_MS)
    : now;
  const from = rested.getTime() - now.getTime() > REST_SLACK_MS ? rested : now;
  const start = employeeStartTime(from, timezone, pace);
  return start > now ? start : null;
}

/** The minute of the hour these schedules start from, or a new one. */
export const employeeMinute = (crons: readonly string[]) =>
  Number(/^\d+/.exec(crons[0] ?? "")?.[0] ?? randomInt(60)) % 60;

/** Every 20 minutes day and night, or hourly by day. */
export const employeeWorkCrons = (minute: number, { nonstop }: Pace) => [
  nonstop
    ? `${[0, 20, 40]
        .map((offset) => (minute + offset) % 60)
        .sort((a, b) => a - b)
        .join(",")} * * * *`
    : `${minute} ${NIGHT_UNTIL}-${NIGHT_FROM - 1} * * *`,
];

export const employeeReviewCrons = (minute: number, { nonstop }: Pace) => [
  nonstop
    ? `${minute} */6 * * *`
    : `${minute} ${NIGHT_UNTIL},${NIGHT_UNTIL + 6},${NIGHT_UNTIL + 12} * * *`,
];
