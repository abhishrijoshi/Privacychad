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

/** Today's tasks and the person's agents, from the reads the app already has. */
export function useHomeData(): HomeData {
  const queries = useSpaceQueries();
  const bots = useQuery(queries.bots.list.queryOptions());
  // A server that has not turned tasks on refuses this read; chats still fill the list.
  const tickets = useQuery({
    ...queries.tickets.list.queryOptions({ input: { scope: "board" } }),
    retry: false,
  });
  const active = useQuery({
    ...queries.runs.list.queryOptions({ input: { filter: "active" } }),
    refetchInterval: (query) => (query.state.data?.runs.length ? WORKING_REFRESH_MS : false),
  });
  const recent = useQuery(queries.runs.list.queryOptions({ input: { filter: "recent" } }));
  const tasks = useMemo(
    () =>
      buildHomeTasks({
        tickets: tickets.data?.tickets ?? [],
        active: active.data?.runs ?? [],
        recent: recent.data?.runs ?? [],
        botNames: new Map((bots.data ?? []).map((bot) => [bot.id, bot.name])),
      }),
    [active.data, bots.data, recent.data, tickets.data],
  );
  return {
    tasks,
    bots: bots.data ?? [],
    loading: active.isPending && !active.data,
    error: active.data ? null : active.error,
    refresh: async () => {
      await Promise.all([bots.refetch(), tickets.refetch(), active.refetch(), recent.refetch()]);
    },
  };
}
