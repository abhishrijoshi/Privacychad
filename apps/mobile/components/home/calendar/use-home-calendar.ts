import { useLingui } from "@lingui/react/macro";
import type { LabFeature, Routine } from "@rakazo/contracts";
import { hasLab, ROUTINE_MENTION_BATCH_MAX } from "@rakazo/contracts";
import {
  buildHomeCalendar,
  errorCode,
  homeMonth,
  homeRoutineEntries,
  localDateKey,
} from "@rakazo/core";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useMemo } from "react";
import { Alert } from "react-native";
import { useSpaceChanges } from "../../../lib/api/roster-signals";
import { errorText } from "../../../lib/api/user-error";
import type { HomeData } from "../../../lib/home/use-home-data";
import {
  accountRpcQuery,
  queryClient,
  refreshRpcQueries,
  rpcQuery,
  useSave,
} from "../../../lib/query/query";
import { ACCOUNT_SETTINGS } from "../../../lib/query/settings-target";

const CALENDAR: LabFeature = "calendar";

type RoutineRead = { data?: { routines: Routine[] }[]; isLoading: boolean };
// Kept outside the hook so the joined list stays the same between renders.
const joinRoutines = (reads: RoutineRead[]) => ({
  rows: reads.flatMap((read) => read.data?.flatMap((bot) => bot.routines) ?? []),
  loading: reads.some((read) => read.isLoading),
});

/** The month `day` falls in: the calendar when it is on, else what the app knows without it. */
export function useHomeCalendar({ data, day, today }: { data: HomeData; day: Date; today: Date }) {
  const { t } = useLingui();
  const focused = useIsFocused();
  const monthKey = localDateKey(day).slice(0, 7);
  // Keyed on the month, so picking another day of it keeps the same read.
  const month = useMemo(() => homeMonth(day), [monthKey]);
  const meRead = rpcQuery("me");
  const me = useQuery(meRead, queryClient);
  const labOn = hasLab(me.data?.labs, CALENDAR);
  const range = useQuery(
    {
      ...rpcQuery("calendar/range", { from: month.from, to: month.to }),
      enabled: focused && labOn,
    },
    queryClient,
  );
  // Turned off on another device, or by the server: off is a state here, not a failure.
  const refused = errorCode(range.error) === "FORBIDDEN" || errorCode(range.error) === "NOT_FOUND";
  const off = Boolean(me.data) && (!labOn || refused);
  // Off, the server's calendar says nothing, but the agents' routines are still known.
  const botIds = data.bots.map((bot) => bot.id);
  const chunks: string[][] = [];
  for (let start = 0; start < botIds.length; start += ROUTINE_MENTION_BATCH_MAX)
    chunks.push(botIds.slice(start, start + ROUTINE_MENTION_BATCH_MAX));
  const routines = useQueries(
    {
      queries: chunks.map((ids) => ({
        ...rpcQuery("routines/listForMentions", { botIds: ids }),
        enabled: focused && off,
      })),
      combine: joinRoutines,
    },
    queryClient,
  );
  // An account without tasks is refused this read; its days then hold only the calendar.
  const tickets = useQuery(
    { ...rpcQuery("tickets/list", { scope: "board" }), enabled: focused },
    queryClient,
  ).data?.tickets;

  const refreshRange = () => refreshRpcQueries("calendar/range");
  useSpaceChanges("collections", refreshRange, focused);
  useSpaceChanges("meetings", refreshRange, focused);
  useSpaceChanges(
    "routines",
    () => {
      void refreshRange();
      if (off) void refreshRpcQueries("routines/listForMentions");
    },
    focused,
  );

  const turnOn = useSave({
    target: ACCOUNT_SETTINGS,
    save: async (_input: undefined, send) => {
      const saved = await send("preferences/update", {
        labToggle: { feature: CALENDAR, enabled: true },
      });
      queryClient.setQueryData(meRead.queryKey, saved);
      queryClient.setQueryData(accountRpcQuery("me").queryKey, saved);
    },
    onSaved: refreshRange,
    onFailed: (cause) => Alert.alert(t`Calendar`, errorText(cause, t`Could not save`)),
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
  const error = me.data ? (off || range.data ? null : range.error) : me.error;
  return {
    items,
    loading: !error && (off ? routines.loading : !range.data),
    error,
    retry: () => void (me.data ? range.refetch() : me.refetch()),
    /** The full calendar screen answers only while the calendar is on. */
    on: Boolean(me.data) && !off,
    /** Null when the calendar is on or this server does not offer it. */
    turnOn:
      off && hasLab(me.data?.labsAvailable, CALENDAR)
        ? { run: () => turnOn.run(undefined), pending: turnOn.pending }
        : null,
  };
}
