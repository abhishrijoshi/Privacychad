import type { HomeTask, HomeTasks } from "./home-tasks.js";

/** One question of one task: the same task can ask again. */
export function homeReviewId(task: Pick<HomeTask, "key" | "waitingMessageId">): string {
  return `${task.key} ${task.waitingMessageId ?? ""}`;
}

/**
 * What an open Review does once its question is answered, so it stays in place while an agent asks
 * one thing after another: the next question, `working` while that agent may still ask, or `over`.
 */
export function nextHomeReview(
  tasks: Pick<HomeTasks, "needsYou" | "working">,
  last: HomeTask,
  answered: ReadonlySet<string>,
): HomeTask | "working" | "over" {
  const sameTask = (task: HomeTask) =>
    task.key === last.key || (last.runId !== null && task.runId === last.runId);
  // Its next question can come from a new run in the same chat.
  const sameChat = (task: HomeTask) =>
    last.groupId !== null
      ? task.groupId === last.groupId
      : last.botId !== null && task.botId === last.botId && task.groupId === null;
  const open = tasks.needsYou.filter((task) => !answered.has(homeReviewId(task)));
  const next = open.find(sameTask) ?? open.find(sameChat) ?? open[0];
  if (next) return next;
  // Checking finished work asks nothing of the agent, so there is nothing to wait for.
  if (last.waitingMessageId === null) return "over";
  // The answered question stays in the list until the next read.
  return [...tasks.needsYou, ...tasks.working].some((task) => sameTask(task) || sameChat(task))
    ? "working"
    : "over";
}
