import { useLingui } from "@lingui/react/macro";
import type { CardAnswer, ThreadMessage } from "@rakazo/contracts";
import type { AskBlock, HomeTask } from "@rakazo/core";
import { allowAllThenAnswer, errorCode, isApprovalAskBlock } from "@rakazo/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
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

/** Nobody reads a request in less, but a second press meant for the last one can land by then. */
const READ_FIRST_MS = 800;

/**
 * The next review takes the place of the answered one, with its buttons in the same spot. A press
 * that comes right after it appears was meant for the last one, so it does nothing.
 */
export function useReadFirst() {
  const [shownAt] = useState(() => performance.now());
  return (act: () => void) => () => {
    if (performance.now() - shownAt >= READ_FIRST_MS) act();
  };
}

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
  return (
    answer: CardAnswer["answer"],
    accepted?: () => void,
    /** Turns on "Allow all" first; the card is answered only once that worked. */
    startAllowAll?: () => Promise<void>,
  ) => {
    async function send() {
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
        throw new Error(t`This was already answered, or it expired.`);
      }
    }
    return once(async () => {
      await (startAllowAll ? allowAllThenAnswer(startAllowAll, send) : send());
      accepted?.();
    });
  };
}
