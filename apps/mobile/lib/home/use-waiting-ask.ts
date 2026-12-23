import type { ThreadMessage } from "@rakazo/contracts";
import type { AskBlock, AskOutcome, HomeReview, HomeTask } from "@rakazo/core";
import { askOutcome, homeReview, isPendingTakeoverComputer, pendingAsk } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { queryClient, rpcQuery } from "../query/query";

export type WaitingAsk = {
  block: AskBlock | null;
  review: HomeReview | null;
  message: { id: string; runId: string | null } | null;
  target: { botId: string } | { groupId: string } | null;
  loading: boolean;
  error: unknown;
  /** What the agent asks the person to do on its screen, when that is what it waits for. */
  takeover: string | null;
  /** How the card ended, once it no longer waits. */
  outcome: AskOutcome | null;
  /** Reads the card again. */
  refresh: () => Promise<void>;
};

/**
 * The card a task waits on, read from its chat without marking the chat read. Every caller with the
 * same task shares one read. All null when the task names no card.
 */
export function useWaitingAsk(
  task: Pick<HomeTask, "botId" | "groupId" | "waitingMessageId">,
): WaitingAsk {
  const { botId, groupId, waitingMessageId } = task;
  const target = useMemo(
    () => (groupId ? { groupId } : botId ? { botId } : null),
    [botId, groupId],
  );
  const read = rpcQuery("threads/messages", {
    ...(target ?? { botId: "" }),
    around: { messageId: waitingMessageId ?? "" },
    // A card another agent's request led to is left out of an ordinary page.
    includePeerRuns: true,
  });
  const select = useCallback(
    (page: { messages: ThreadMessage[] }) =>
      page.messages.find((message) => message.id === waitingMessageId) ?? null,
    [waitingMessageId],
  );
  const enabled = target !== null && waitingMessageId !== null;
  const query = useQuery({ ...read, select, enabled }, queryClient);
  const message = query.data ?? null;
  const card = useMemo(() => {
    const block = message ? pendingAsk(message.blocks) : null;
    const takeover = message?.blocks.find(isPendingTakeoverComputer);
    return {
      block,
      review: block ? homeReview(block) : null,
      message: message ? { id: message.id, runId: message.runId ?? null } : null,
      takeover: takeover?.kind === "computer" ? takeover.text : null,
      outcome: message ? askOutcome(message.blocks) : null,
    };
  }, [message]);
  const { refetch } = query;
  const refresh = useCallback(async () => {
    if (enabled) await refetch();
  }, [enabled, refetch]);
  return {
    ...card,
    target,
    loading: enabled && query.isPending,
    error: query.data === undefined ? query.error : null,
    refresh,
  };
}
