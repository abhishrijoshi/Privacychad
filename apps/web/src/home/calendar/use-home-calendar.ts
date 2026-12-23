import { useLingui } from "@lingui/react/macro";
import type { Routine } from "@rakazo/contracts";
import { parseLabs, ROUTINE_MENTION_BATCH_MAX } from "@rakazo/contracts";
import {
  buildHomeCalendar,
  errorCode,
  followStream,
  homeMonth,
  homeRoutineEntries,
  localDateKey,
} from "@rakazo/core";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { setLabs } from "../../lib/bootstrap";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
import { useLab } from "../../lib/use-lab";
import type { HomeData } from "../use-home-data";

type RoutineRead = { data?: { routines: Routine[] }[]; isLoading: boolean };
// Kept outside the hook so the joined list stays the same between renders.
const joinRoutines = (reads: RoutineRead[]) => ({
  rows: reads.flatMap((read) => read.data?.flatMap((bot) => bot.routines) ?? []),
  loading: reads.some((read) => read.isLoading),
});

/** The month `day` falls in: the calendar when it is on, else what the app knows without it. */
export function useHomeCalendar({ data, day, today }: { data: HomeData; day: Date; today: Date }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const labOn = useLab("calendar");
  const monthKey = localDateKey(day).slice(0, 7);
  // Keyed on the month, so picking another day of it keeps the same read.
  const month = useMemo(() => homeMonth(day), [monthKey]);
  const range = useQuery({
    ...queries.calendar.range.queryOptions({ input: { from: month.from, to: month.to } }),
    enabled: labOn,
    refetchOnWindowFocus: "always",
  });
  // Turned off on another device, or by the server: off is a state here, not a failure.
  const refused = errorCode(range.error) === "FORBIDDEN" || errorCode(range.error) === "NOT_FOUND";
  const off = !labOn || refused;
  const me = useQuery({ ...queries.me.queryOptions(), enabled: off }).data;
  // Off, the server's calendar says nothing, but the agents' routines are still known.
  const botIds = data.bots.map((bot) => bot.id);
  const chunks: string[][] = [];
  for (let start = 0; start < botIds.length; start += ROUTINE_MENTION_BATCH_MAX)
    chunks.push(botIds.slice(start, start + ROUTINE_MENTION_BATCH_MAX));
  const routines = useQueries({
    queries: chunks.map((ids) => ({
      ...queries.routines.listForMentions.queryOptions({ input: { botIds: ids } }),
      enabled: off,
    })),
    combine: joinRoutines,
  });
  // An account without tasks is refused this read; its days then hold only the calendar.
  const tickets = useQuery({
    ...queries.tickets.list.queryOptions({ input: { scope: "board" } }),
    retry: false,
  }).data?.tickets;

  useEffect(
    () =>
      followStream(
        (signal) => queries.notifications.subscribe.call(undefined, { signal }),
        (frame) => {
          if (
            frame.type === "collections" ||
            frame.type === "routines" ||
            frame.type === "meetings" ||
            frame.type === "meetingCalendar"
          )
            void spaceChanged(frame.type, queryClient);
        },
      ),
    [queryClient, queries],
  );

  const turnOn = useSave({
    save: (_: undefined, client) =>
      client.preferences.update({ labToggle: { feature: "calendar", enabled: true } }),
    stale: [
      queries.me.queryKey(),
      queries.bootstrap.queryKey({ input: {} }),
      queries.calendar.key(),
    ],
    onSaved: (saved) => setLabs(parseLabs(saved.labs)),
    failed: t`Couldn't turn on calendar`,
  });

  const { needsYou, working } = data.tasks;
  const entries = off ? undefined : range.data;
  const items = useMemo(
    () =>
      buildHomeCalendar({
        days: month.days,
        entries: entries ?? homeRoutineEntries(routines.rows, month),
        tasks: { needsYou, working },
        tickets: tickets ?? [],
        today,
      }),
    [month, entries, routines.rows, needsYou, working, tickets, today],
  );
  const error = off || range.data ? null : range.error;
  return {
    items,
    loading: !error && (off ? routines.loading : !range.data),
    error,
    refetch: () => void range.refetch(),
    /** Entries can be added and changed only while the calendar is on. */
    on: !off,
    /** Null when the calendar is on or this server does not offer it. */
    turnOn:
      off && parseLabs(me?.labsAvailable).includes("calendar")
        ? { run: () => turnOn.run(undefined), pending: turnOn.pending }
        : null,
  };
}
