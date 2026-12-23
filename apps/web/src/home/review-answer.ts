import { useLingui } from "@lingui/react/macro";
import type { ThreadMessage } from "@rakazo/contracts";
import type { AskBlock, HomeTask } from "@rakazo/core";
import { errorCode, isApprovalAskBlock } from "@rakazo/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useSpaceQueries } from "../lib/query/query";
import { useSpaceRpc } from "../lib/query/space-rpc";

export type ReviewChat = { groupId: string } | { botId: string };

export function reviewChat(task: Pick<HomeTask, "botId" | "groupId">): ReviewChat | null {
  if (task.groupId) return { groupId: task.groupId };
  return task.botId ? { botId: task.botId } : null;
}

export function chatPath(chat: ReviewChat, messageId?: string | null): string {
  const path =
    "groupId" in chat
      ? `/app/g/${encodeURIComponent(chat.groupId)}`
      : `/app/${encodeURIComponent(chat.botId)}`;
  return messageId ? `${path}?m=${encodeURIComponent(messageId)}` : path;
}

/** The page of the chat that holds a waiting card, asked for the same way everywhere. */
export const waitingPage = (chat: ReviewChat, messageId: string) => ({
  ...chat,
  around: { messageId },
});

/** Runs one act for this review: a second press joins the first, and success is never repeated. */
export function useOnce(onDone: () => void) {
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const inFlight = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (act: () => Promise<unknown>): Promise<void> => {
    inFlight.current ??= (async () => {
      try {
        await act();
      } catch (error) {
        inFlight.current = null;
        throw error;
      }
      await Promise.allSettled([
        client.invalidateQueries({ queryKey: queries.runs.list.key() }),
        client.invalidateQueries({ queryKey: queries.tickets.key() }),
      ]);
      // Someone who has moved on to another task keeps the one they are reading.
      if (mounted.current) done.current();
    })();
    return inFlight.current;
  };
}

/** Answers the card the person is looking at, through the same call the chat uses. */
export function useAnswer({
  chat,
  message,
  block,
  onDone,
}: {
  chat: ReviewChat;
  message: ThreadMessage;
  block: AskBlock;
  onDone: () => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const once = useOnce(onDone);
  return (answer: string, accepted?: () => void) =>
    once(async () => {
      try {
        await rpc.threads.answer({
          ...chat,
          runId: message.runId ?? "",
          messageId: message.id,
          answer,
          ...(isApprovalAskBlock(block) ? { approvalEffectId: block.approvalEffectId } : {}),
        });
      } catch (error) {
        if (errorCode(error) !== "CONFLICT") throw error;
        throw new Error(t`This was already answered, or it expired. Your press changed nothing.`);
      }
      accepted?.();
    });
}
