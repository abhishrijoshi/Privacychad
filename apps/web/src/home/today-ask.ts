import type { HomeTask } from "@rakazo/core";
import { homeReview, pendingAsk, plainTextFromMarkdown } from "@rakazo/core";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../lib/query/query";
import { reviewChat, waitingPage } from "./review-answer";

type AskSummary = {
  loading: boolean;
  /** Who a message goes to, which site is paid, or the question itself. */
  detail: string | null;
  /** What a payment comes to, as the page shows it. */
  amount: string | null;
};

/** The one line a waiting card adds to its task. Review reads the same page, so it opens at once. */
export function useAskSummary(task: HomeTask, enabled: boolean): AskSummary {
  const queries = useSpaceQueries();
  const chat = reviewChat(task);
  const messageId = task.waitingMessageId;
  const { data, isLoading } = useQuery(
    queries.threads.messages.queryOptions({
      input: enabled && chat && messageId ? waitingPage(chat, messageId) : skipToken,
    }),
  );
  const message = data?.messages.find(({ id }) => id === messageId);
  const ask = message && pendingAsk(message.blocks);
  const review = ask && homeReview(ask);
  const empty = { loading: isLoading, detail: null, amount: null };
  switch (review?.kind) {
    case "send":
      return { ...empty, detail: review.to ?? review.via };
    case "pay":
      return { ...empty, detail: review.site, amount: review.total };
    case "question":
      return { ...empty, detail: plainTextFromMarkdown(review.text).replace(/\s+/g, " ").trim() };
    default:
      return empty;
  }
}
