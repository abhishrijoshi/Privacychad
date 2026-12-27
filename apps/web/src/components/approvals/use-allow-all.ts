import { useAgentAllowAll } from "@rakazo/chat-ui/allow-all";
import type { AllowAllReading } from "@rakazo/core";
import { allowAllReading } from "@rakazo/core";
import { writeSaved } from "@rakazo/core/query";
import type { DataTag, QueryKey } from "@tanstack/react-query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../../lib/query/query";

type Agents = AllowAllReading[];

function useAllowAllQuery() {
  const { allowAll } = useSpaceQueries(null);
  const queryKey = allowAll.list.queryKey() as QueryKey as DataTag<QueryKey, Agents, Error>;
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) =>
      (await allowAll.list.call(undefined, { signal })).map((agent) => allowAllReading(agent)),
    refetchOnMount: true,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  return { ...query, allowAll, queryKey };
}

/** The agents "Allow all" was on for when last read; each one's own `useAllowAll` says if it still is. */
export function useAllowAllAgents(): Agents {
  return useAllowAllQuery().data ?? [];
}

/**
 * The person's own "Allow all for 8 hours" for one agent. Their agents in every Space share one
 * read, taken again on the server's change signal, on focus, on reconnect and when the time is up.
 */
export function useAllowAll(botId: string | undefined) {
  const client = useQueryClient();
  const { allowAll, queryKey, ...read } = useAllowAllQuery();
  return useAgentAllowAll(
    botId,
    read,
    { start: (input) => allowAll.start.call(input), stop: (input) => allowAll.stop.call(input) },
    (update) => writeSaved(client, queryKey, update),
  );
}
