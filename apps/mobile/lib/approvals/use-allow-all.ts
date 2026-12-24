import { useAllowAllTimeLeft } from "@rakazo/chat-ui/allow-all";
import type { AllowAllReading } from "@rakazo/core";
import { allowAllReading } from "@rakazo/core";
import { writeSaved } from "@rakazo/core/query";
import type { QueryFunctionContext } from "@tanstack/react-query";
import { rpc } from "../api/api";
import { accountRpcQuery, queryClient, taggedQueryKey } from "../query/query";
import { useScreenQuery } from "../query/screen-query";

function allowAllQuery() {
  const { queryKey, queryFn } = accountRpcQuery("allowAll/get");
  return {
    queryKey: taggedQueryKey<AllowAllReading>(queryKey),
    queryFn: async (context: QueryFunctionContext) => allowAllReading(await queryFn(context)),
  };
}

/**
 * The person's own "Allow all for 8 hours", read once for every card and screen, and again on the
 * server's change signal, on focus, when the app comes back and when the time is up.
 */
export function useAllowAll() {
  const read = allowAllQuery();
  const { data, isPending, refetch } = useScreenQuery(read);
  const leftMs = useAllowAllTimeLeft(data?.endsAt ?? null, () => void refetch());

  async function change(proc: "allowAll/start" | "allowAll/stop"): Promise<void> {
    try {
      const reading = allowAllReading(await rpc(proc));
      await writeSaved(queryClient, read.queryKey, () => reading);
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
    start: () => change("allowAll/start"),
    stop: () => change("allowAll/stop"),
  };
}
