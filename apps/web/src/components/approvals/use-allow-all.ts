import { useAllowAllTimeLeft } from "@rakazo/chat-ui/allow-all";
import type { AllowAllReading } from "@rakazo/core";
import { allowAllReading } from "@rakazo/core";
import { writeSaved } from "@rakazo/core/query";
import type { DataTag, QueryKey } from "@tanstack/react-query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../../lib/query/query";

/**
 * The person's own "Allow all for 8 hours". It covers every Space, so all of them share one read,
 * taken again on the server's change signal, on focus, on reconnect and when the time is up.
 */
export function useAllowAll() {
  const client = useQueryClient();
  const { allowAll } = useSpaceQueries(null);
  const queryKey = allowAll.get.queryKey() as QueryKey as DataTag<QueryKey, AllowAllReading, Error>;
  const { data, isPending, refetch } = useQuery({
    queryKey,
    queryFn: async ({ signal }) => allowAllReading(await allowAll.get.call(undefined, { signal })),
    refetchOnMount: true,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  const leftMs = useAllowAllTimeLeft(data?.endsAt ?? null, () => void refetch());

  async function change(action: "start" | "stop"): Promise<void> {
    try {
      const reading = allowAllReading(await allowAll[action].call());
      await writeSaved(client, queryKey, () => reading);
    } catch (error) {
      // The server may have done it before the answer was lost.
      void refetch();
      throw error;
    }
  }
  return {
    /** Nothing has said yet whether it is on. */
    loading: isPending,
    running: leftMs > 0,
    leftMs,
    start: () => change("start"),
    stop: () => change("stop"),
  };
}
