import type { RunActivityRow, Ticket } from "@rakazo/contracts";
import { isRunWaitingOnUser, isRunWorking } from "../runs/run-state.js";

/** The three states a person sees. `waiting` is a task that no agent has started yet. */
export type HomeTaskState = "needs_you" | "working" | "waiting" | "done";

export type HomeTaskPriority = Ticket["priority"];

export type HomeTask = {
  /** Stable across refreshes: `ticket:<id>` or `run:<id>`. */
  key: string;
  state: HomeTaskState;
  title: string;
  priority: HomeTaskPriority;
  botId: string | null;
  botName: string | null;
  groupId: string | null;
  ticketId: string | null;
  runId: string | null;
  /** The card that waits for an answer, when `state` is `needs_you`. */
  waitingMessageId: string | null;
  /** 1 to 99, only when the agent itself reported it. Never an estimate. */
  progress: number | null;
  updatedAt: string;
};

export type HomeTasks = Record<"needsYou" | "working" | "waiting" | "done", HomeTask[]>;

/** Finished tasks stay on Today this long. */
export const HOME_DONE_MS = 24 * 60 * 60_000;

/** Background work with no words of its own is not a task a person asked for. */
function runTitle(run: RunActivityRow): string {
  return (run.agentMessage && "text" in run.agentMessage ? run.agentMessage.text : "")
    .concat(run.promptSnippet && !run.agentMessage ? run.promptSnippet : "")
    .replace(/\s+/g, " ")
    .trim();
}

function reportedProgress(ticket: Ticket): number | null {
  return ticket.progress ?? null;
}

const newest = (left: HomeTask, right: HomeTask) => right.updatedAt.localeCompare(left.updatedAt);
const PRIORITY_ORDER: Record<HomeTaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
const byPriority = (left: HomeTask, right: HomeTask) =>
  PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority] || newest(left, right);

/**
 * Today's list, from the tasks and runs the app already loads. A run that belongs to a task shows
 * as that task; a chat that is working or waiting for an answer shows on its own.
 */
export function buildHomeTasks({
  tickets,
  active,
  recent,
  botNames,
  now = Date.now(),
}: {
  tickets: readonly Ticket[];
  active: readonly RunActivityRow[];
  recent: readonly RunActivityRow[];
  botNames: ReadonlyMap<string, string>;
  now?: number;
}): HomeTasks {
  const result: HomeTasks = { needsYou: [], working: [], waiting: [], done: [] };
  const recentEnough = (at: string | null) => at !== null && now - Date.parse(at) < HOME_DONE_MS;
  const usedRuns = new Set<string>();
  const ticketTitles = new Map(tickets.map((ticket) => [ticket.id, ticket.title]));
  // A run from an older server names no task, so it is matched only when its agent has a single
  // open one.
  const openByBot = new Map<string, number>();
  for (const ticket of tickets)
    if (
      ticket.assigneeBotId &&
      !ticket.archivedAt &&
      ticket.status !== "done" &&
      ticket.status !== "closed"
    )
      openByBot.set(ticket.assigneeBotId, (openByBot.get(ticket.assigneeBotId) ?? 0) + 1);

  const runsOf = (ticket: Ticket) => {
    const named = active.filter((row) => row.ticketId === ticket.id);
    if (named.length || !ticket.assigneeBotId || openByBot.get(ticket.assigneeBotId) !== 1)
      return named;
    return active.filter(
      (row) =>
        row.trigger === "tickets" &&
        row.ticketId === undefined &&
        row.botId === ticket.assigneeBotId,
    );
  };

  for (const ticket of tickets) {
    // "Won't do" is not done, and nothing is left to do about it.
    if (ticket.archivedAt || ticket.status === "closed") continue;
    const finished = ticket.status === "done";
    if (finished && !recentEnough(ticket.completedAt ?? ticket.updatedAt)) continue;
    const runs = finished ? [] : runsOf(ticket);
    const run = runs.find((row) => isRunWaitingOnUser(row.status)) ?? runs[0];
    for (const row of runs) usedRuns.add(row.runId);
    const waits = run && isRunWaitingOnUser(run.status);
    const state: HomeTaskState = finished
      ? "done"
      : waits || ticket.status === "blocked" || ticket.status === "review"
        ? "needs_you"
        : ticket.status === "doing" || (run && isRunWorking(run.status))
          ? "working"
          : "waiting";
    const task: HomeTask = {
      key: `ticket:${ticket.id}`,
      state,
      title: ticket.title,
      priority: ticket.priority,
      botId: ticket.assigneeBotId,
      botName: ticket.assigneeBotId ? (botNames.get(ticket.assigneeBotId) ?? null) : null,
      groupId: null,
      ticketId: ticket.id,
      runId: run?.runId ?? null,
      waitingMessageId: (waits && run.waitingMessageId) || null,
      progress: state === "working" ? reportedProgress(ticket) : null,
      updatedAt: run && run.updatedAt > ticket.updatedAt ? run.updatedAt : ticket.updatedAt,
    };
    result[state === "needs_you" ? "needsYou" : state].push(task);
  }

  const seenChats = new Set<string>();
  const addRun = (run: RunActivityRow, state: HomeTaskState) => {
    const title = (run.ticketId && ticketTitles.get(run.ticketId)) || runTitle(run);
    if (!title && state !== "needs_you") return;
    result[state === "needs_you" ? "needsYou" : state].push({
      key: `run:${run.runId}`,
      state,
      title,
      priority: "normal",
      botId: run.botId,
      botName: run.botName,
      groupId: run.groupId,
      ticketId: run.ticketId ?? null,
      runId: run.runId,
      waitingMessageId: run.waitingMessageId ?? null,
      progress: null,
      updatedAt: run.updatedAt,
    });
  };
  for (const run of active) {
    if (usedRuns.has(run.runId)) continue;
    const waits = isRunWaitingOnUser(run.status);
    // Task work already shows as its task, unless it waits for an answer.
    if (run.trigger === "tickets" && !waits) continue;
    if (!waits && !isRunWorking(run.status)) continue;
    seenChats.add(run.threadId);
    addRun(run, waits ? "needs_you" : "working");
  }
  // One finished line per chat, its latest, so a long talk does not fill the list.
  for (const run of [...recent].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    if (run.status !== "completed" || run.trigger === "tickets") continue;
    if (!recentEnough(run.updatedAt) || seenChats.has(run.threadId)) continue;
    seenChats.add(run.threadId);
    addRun(run, "done");
  }
  result.needsYou.sort(byPriority);
  result.working.sort(byPriority);
  result.waiting.sort(byPriority);
  result.done.sort(newest);
  return result;
}
