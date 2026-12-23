import type { HomeTask } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { hapticSuccess } from "../../../lib/native/haptics";
import { queryClient, refreshRpcQueries, rpcQuery, useSave } from "../../../lib/query/query";

/** `null` marks the task done; a note sends it back. */
type TicketDecision = { note: string | null };

/** A task that waits for the person without a card in its chat: what it says, and their decision. */
export function useTicketReview(
  task: Pick<HomeTask, "ticketId">,
  enabled: boolean,
  onDecided: (decision: TicketDecision) => void,
) {
  const id = task.ticketId ?? "";
  const on = enabled && task.ticketId !== null;
  // Read again each time it opens: a decision is made on what the agent said last.
  const read = { enabled: on, refetchOnMount: "always" } as const;
  const ticket = useQuery({ ...rpcQuery("tickets/get", { id }), ...read }, queryClient);
  const comments = useQuery(
    { ...rpcQuery("tickets/comments", { ticketId: id }), ...read },
    queryClient,
  );
  const posted = useRef<string | null>(null);
  const decide = useSave({
    save: async ({ note }: TicketDecision, send) => {
      // The note is written first, so the agent never finds the task back without it. When only the
      // move fails, pressing again does not write the same note twice.
      if (note !== null && posted.current !== note) {
        await send("tickets/comment", { ticketId: id, body: note });
        posted.current = note;
      }
      await send("tickets/move", { id, status: note === null ? "done" : "todo" });
    },
    onSaved: (_, decision) => {
      hapticSuccess();
      void refreshRpcQueries("tickets/comments");
      onDecided(decision);
    },
  });
  return {
    ticket: ticket.data ?? null,
    comments: comments.data ?? [],
    commentsError: comments.data ? null : comments.error,
    loading: on && (ticket.isPending || comments.isPending),
    error: ticket.data ? null : ticket.error,
    retry: () => void Promise.all([ticket.refetch(), comments.refetch()]),
    decide,
  };
}
