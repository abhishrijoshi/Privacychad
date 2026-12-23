import { plural, t } from "@lingui/core/macro";
import type { HomeReview, HomeTask } from "@rakazo/core";

/** The big line: how many things wait for the person, or that none does. */
export function todayHeadline(needsYou: number): string {
  if (needsYou === 0) return t`Nothing needs you`;
  return t`${plural(needsYou, { one: "# thing needs you", other: "# things need you" })}`;
}

type WaitingWords = {
  title: string;
  /** Who it goes to, who is paid, or the question. Null when the card has not said. */
  detail: string | null;
  amount: string | null;
};

/** What a waiting task shows before Review opens, read only from the card that waits. */
export function waitingWords(task: HomeTask, review: HomeReview | null): WaitingWords {
  const name = task.botName;
  const title = task.title || (name ? t`${name} needs your answer` : t`Your answer is needed`);
  switch (review?.kind) {
    case "send":
      return { title, detail: sendDetail(review), amount: null };
    case "pay":
      return { title, detail: review.site, amount: review.total };
    case "secret":
      return { title, detail: t`Needs a login or a code from you`, amount: null };
    case "question":
      // A chat with no words of its own is named by its question.
      return task.title
        ? { title, detail: review.text, amount: null }
        : { title: review.text, detail: null, amount: null };
    default:
      return { title, detail: null, amount: null };
  }
}

function sendDetail(review: Extract<HomeReview, { kind: "send" }>): string {
  const { channel, to, via } = review;
  if (channel === "post") return t`A post on ${via}`;
  if (channel === "email") return to ? t`To ${to}, by email` : t`An email`;
  return to ? t`To ${to}, on ${via}` : t`A message on ${via}`;
}

/** The small line under a task in the list. */
export function taskStatus(task: HomeTask): string {
  const { botName: name, progress } = task;
  if (task.state === "done") return name ?? t`Done`;
  if (task.state === "waiting") return t`Not started yet`;
  if (progress !== null) return t`${progress}% done`;
  return name ? t`${name} is working on it` : t`Working on it`;
}
