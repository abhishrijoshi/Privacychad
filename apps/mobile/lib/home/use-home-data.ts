import type { Bot } from "@rakazo/contracts";
import type { HomeTasks } from "@rakazo/core";
import { buildHomeTasks } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useCallback, useMemo } from "react";
import { useSpaceChanges } from "../api/roster-signals";
import { queryClient, refreshRpcQueries, rpcQuery } from "../query/query";

/** While something works, its line keeps moving even if a live update is missed. */
const WORKING_REFRESH_MS = 15_000;

export type HomeData = {
  tasks: HomeTasks;
  bots: Bot[];
  /** Nothing has ever loaded and the first read is still on its way. */
  loading: boolean;
  /** The first read failed and there is nothing saved to show. */
  error: unknown;
  refreshing: boolean;
  refresh: () => Promise<void>;
};

/** Tasks are off for this account, or the server is older than them. Nothing is wrong then. */
function refusedTasks(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && [400, 403, 404, 405, 501].includes(status);
}

/** Today's tasks and the person's agents, from the reads the app already has. */
export function useHomeData(): HomeData {
  return useHomeDataWhile(useIsFocused());
}

/** The same for what is not a screen, such as the rail beside an open chat. */
export function useHomeDataWhile(focused: boolean): HomeData {
  const bots = useQuery({ ...rpcQuery("bots/list"), enabled: focused }, queryClient);
  // A server that has not turned tasks on refuses this read; chats still fill the list.
  const tickets = useQuery(
    { ...rpcQuery("tickets/list", { scope: "board" }), enabled: focused },
    queryClient,
  );
  // The new server's own list for Today holds task work too; an older one has only the chats'.
  const today = useQuery(
    {
      ...rpcQuery("home/runs"),
      enabled: focused,
      refetchInterval: (query) =>
        focused && query.state.data?.runs.length ? WORKING_REFRESH_MS : false,
    },
    queryClient,
  );
  const active = useQuery(
    {
      ...rpcQuery("runs/list", { filter: "active" }),
      enabled: focused && today.isError,
      refetchInterval: (query) =>
        focused && query.state.data?.runs.length ? WORKING_REFRESH_MS : false,
    },
    queryClient,
  );
  const running = today.data ?? active.data;
  const recent = useQuery(
    { ...rpcQuery("runs/list", { filter: "recent" }), enabled: focused },
    queryClient,
  );
  const refresh = useCallback(async () => {
    await bestEffort(
      "refresh today",
      Promise.all([
        refreshRpcQueries("bots/list"),
        refreshRpcQueries("tickets/list"),
        refreshRpcQueries("runs/list"),
        refreshRpcQueries("home/runs"),
      ]),
    );
  }, []);
  useSpaceChanges("runs", refresh, focused);
  useSpaceChanges("board", refresh, focused, { onForeground: false });
  const tasks = useMemo(
    () =>
      buildHomeTasks({
        tickets: tickets.data?.tickets ?? [],
        active: running?.runs ?? [],
        recent: recent.data?.runs ?? [],
        botNames: new Map((bots.data ?? []).map((bot) => [bot.id, bot.name])),
      }),
    [bots.data, recent.data, running, tickets.data],
  );
  return {
    tasks,
    bots: bots.data ?? [],
    // Tasks count too, or Today would say that nothing needs anyone before it knows.
    loading: (!running && !active.isError) || tickets.isPending,
    error: running
      ? tickets.data || refusedTasks(tickets.error)
        ? null
        : tickets.error
      : active.error,
    refreshing: today.isRefetching || tickets.isRefetching,
    refresh,
  };
}
