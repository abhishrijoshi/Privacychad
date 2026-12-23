import type { HomeTask } from "@rakazo/core";

type ReviewChoice = {
  task: HomeTask | null;
  /** Questions the person closed. They wait in the list and are not offered again by themselves. */
  closed: readonly string[];
};

export const NO_REVIEW: ReviewChoice = { task: null, closed: [] };

/** One question of one task: the same task can ask again later. */
export function reviewId(task: HomeTask): string {
  return `${task.key} ${task.waitingMessageId ?? ""}`;
}

/**
 * What Review shows beside the list: the task the person opened, else the one already there, else
 * the first that needs them. The one on show never gives way to a newer one, so a button cannot
 * change its meaning under someone's finger. Returns `previous` when nothing changed.
 */
export function chooseReview(
  previous: ReviewChoice,
  needsYou: readonly HomeTask[],
  opened: string | null,
): ReviewChoice {
  const find = (key: string | undefined | null) => needsYou.find((task) => task.key === key);
  const closed = previous.closed.filter((id) =>
    needsYou.some((task) => reviewId(task) === id && task.key !== opened),
  );
  const task =
    find(opened) ??
    find(previous.task?.key) ??
    needsYou.find((waiting) => !closed.includes(reviewId(waiting))) ??
    null;
  return task === previous.task && closed.length === previous.closed.length
    ? previous
    : { task, closed };
}

/** The person answered or closed the task on show. */
export function closeReview(choice: ReviewChoice): ReviewChoice {
  return choice.task ? { task: null, closed: [...choice.closed, reviewId(choice.task)] } : choice;
}
