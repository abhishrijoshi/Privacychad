import { useAgentAllowAll } from "@rakazo/chat-ui/allow-all";
import type { AllowAllReading } from "@rakazo/core";
import { allowAllReading } from "@rakazo/core";
import { writeSaved } from "@rakazo/core/query";
import type { QueryFunctionContext } from "@tanstack/react-query";
import { rpc } from "../api/api";
import { accountRpcQuery, queryClient, taggedQueryKey } from "../query/query";
import { useScreenQuery } from "../query/screen-query";

function allowAllQuery() {
  const { queryKey, queryFn } = accountRpcQuery("allowAll/list");
  return {
    queryKey: taggedQueryKey<AllowAllReading[]>(queryKey),
    queryFn: async (context: QueryFunctionContext) =>
      (await queryFn(context)).map((agent) => allowAllReading(agent)),
  };
}

/** The agents "Allow all" was on for when last read; each one's own `useAllowAll` says if it still is. */
export function useAllowAllAgents(): AllowAllReading[] {
  return useScreenQuery(allowAllQuery()).data ?? [];
}

/**
 * The person's own "Allow all for 8 hours" for one agent. Every card and screen shares one read,
 * taken again on the server's change signal, on focus, when the app comes back and when the time
 * is up.
 */
export function useAllowAll(botId: string | undefined) {
  const read = allowAllQuery();
  return useAgentAllowAll(
    botId,
    useScreenQuery(read),
    {
      start: (input) => rpc("allowAll/start", input),
      stop: (input) => rpc("allowAll/stop", input),
    },
    (update) => writeSaved(queryClient, read.queryKey, update),
  );
}
