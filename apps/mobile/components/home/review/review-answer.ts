import type { CardAnswer } from "@rakazo/contracts";
import { OutgoingDraftValues, outgoingDraftAnswer } from "@rakazo/contracts";
import { allowAllThenAnswer } from "@rakazo/core";
import { useState } from "react";
import type { WaitingAsk } from "../../../lib/home/use-waiting-ask";
import { useSave } from "../../../lib/query/query";
import { answerThreadMessage } from "../../../lib/thread/thread-answer";

/** Why a message cannot be sent as it stands. */
export type DraftProblem = "recipient" | "address" | "text";

export function draftProblem(values: OutgoingDraftValues): DraftProblem | null {
  const checked = OutgoingDraftValues.safeParse(values);
  if (checked.success) return null;
  if (values.kind !== "post" && !values.to.trim()) return "recipient";
  return checked.error.issues.some((issue) => issue.path[0] === "to") ? "address" : "text";
}

type Answer = CardAnswer["answer"];

type AnswerInput = {
  answer: Answer;
  dismiss?: boolean;
  /** Turns on "Allow all" first; the card is answered only once that worked. */
  start?: () => Promise<void>;
  /** For a control that waits for the outcome and shows a failure itself. */
  waiter?: { resolve: () => void; reject: (error: Error) => void };
};

/**
 * One answer to one card: a second press does nothing once one is on its way or accepted, and a
 * failed one leaves everything as it was, so it can be pressed again. `onAccepted` runs when the
 * server has taken the answer, before the card is read again.
 */
export function useReviewAnswer(
  { block, message, target, refresh }: Pick<WaitingAsk, "block" | "message" | "target" | "refresh">,
  onAccepted: (answer: Answer) => void,
) {
  const [refused, setRefused] = useState(false);
  const save = useSave({
    save: async ({ answer, dismiss, start }: AnswerInput, send) => {
      if (!message?.runId || !target) throw new Error("This card cannot take an answer");
      const { runId } = message;
      const post = async (): Promise<"accepted" | "refused"> => {
        try {
          await answerThreadMessage(
            {
              botId: "botId" in target ? target.botId : undefined,
              groupId: "groupId" in target ? target.groupId : undefined,
              readOnly: false,
              // Names the approval that was read, so the server refuses the press for any other.
              rpc: (proc, body) =>
                send(proc, {
                  ...body,
                  ...(block?.approvalEffectId && { approvalEffectId: block.approvalEffectId }),
                }),
              isCurrentTarget: () => true,
              isFocused: () => true,
              // The confirmation is shown first, in the words of the card that was answered.
              refresh: async () => undefined,
              // Reading the card here is not reading the chat, so its unread mark stays.
              markRead: () => undefined,
            },
            { id: message.id, runId },
            answer,
            undefined,
            dismiss,
          );
          return "accepted";
        } catch (error) {
          if (!(error instanceof Error && "code" in error && error.code === "CONFLICT"))
            throw error;
          // Answered elsewhere, expired, or not this person's to answer: the card itself says which.
          await refresh();
          return "refused";
        }
      };
      return start ? allowAllThenAnswer(start, post) : post();
    },
    closesScreen: true,
    onSaved: (result, { answer, waiter }) => {
      waiter?.resolve();
      if (result === "refused") return setRefused(true);
      onAccepted(answer);
      void refresh();
    },
    onFailed: (error, { waiter }) => waiter?.reject(error),
  });
  const press = (answer: string, options?: { dismiss: boolean }) =>
    save.run({ answer, ...options });
  return {
    /** The answer on its way, or null. */
    pending: save.pending ? (save.input?.answer ?? null) : null,
    /** The answer on its way began with "Allow all". */
    allowingAll: save.pending && Boolean(save.input?.start),
    /** The server no longer takes an answer to this card. */
    refused,
    error: save.input?.waiter ? null : save.error,
    press,
    /** Sends the message as edited, unless it is missing something. */
    pressDraft: (values: OutgoingDraftValues, start?: () => Promise<void>) => {
      if (!draftProblem(values)) save.run({ answer: outgoingDraftAnswer(values), start });
    },
    answer: (answer: Answer) =>
      new Promise<void>((resolve, reject) => save.run({ answer, waiter: { resolve, reject } })),
  };
}
