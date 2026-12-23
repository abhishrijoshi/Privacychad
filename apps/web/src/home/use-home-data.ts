import type { Bot } from "@rakazo/contracts";
import type { HomeTasks } from "@rakazo/core";
import { buildHomeTasks } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSpaceQueries } from "../lib/query/query";

/** While something works, its line keeps moving even if a live update is missed. */
const WORKING_REFRESH_MS = 15_000;

export type HomeData = {
  tasks: HomeTasks;
  bots: Bot[];
  /** Nothing has ever loaded and the first read is still on its way. */
  loading: boolean;
  /** The first read failed and there is nothing saved to show. */
  error: unknown;
  refresh: () => Promise<void>;
};

/** Tasks are off for this account, or the server is older than them. Nothing is wrong then. */
function refusedTasks(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && [400, 403, 404, 405, 501].includes(status);
}

/** Today's tasks and the person's agents, from the reads the app already has. */
export function useHomeData(): HomeData {
  const queries = useSpaceQueries();
  const bots = useQuery(queries.bots.list.queryOptions());
  // A server that has not turned tasks on refuses this read; chats still fill the list.
  const tickets = useQuery({
    ...queries.tickets.list.queryOptions({ input: { scope: "board" } }),
    retry: false,
  });
  // The new server's own list for Today holds task work too; an older one has only the chats'.
  const today = useQuery({
    ...queries.home.runs.queryOptions(),
    retry: false,
    refetchInterval: (query) => (query.state.data?.runs.length ? WORKING_REFRESH_MS : false),
  });
  const active = useQuery({
    ...queries.runs.list.queryOptions({ input: { filter: "active" } }),
    enabled: today.isError,
    refetchInterval: (query) => (query.state.data?.runs.length ? WORKING_REFRESH_MS : false),
  });
  const running = today.data ?? active.data;
  const recent = useQuery(queries.runs.list.queryOptions({ input: { filter: "recent" } }));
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
    refresh: async () => {
      await Promise.all([bots.refetch(), tickets.refetch(), today.refetch(), recent.refetch()]);
    },
  };
}
