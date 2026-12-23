import { t } from "@lingui/core/macro";
import type { HomeStartPriority, HomeTaskAttempt } from "@rakazo/core";
import { AiConsentBlocked, newClientId, startHomeTask } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useEffect, useSyncExternalStore } from "react";
import { captureApiRequestContext } from "../api/api";
import { errorText } from "../api/user-error";
import { hapticSuccess } from "../native/haptics";
import {
  accountRpcQuery,
  queryClient,
  refreshRpcQueries,
  rpcQuery,
  sendWith,
} from "../query/query";

export type TaskDraft = {
  text: string;
  /** Who does it. Only ever set by a tap: nobody is picked for the person. */
  botId: string | null;
  priority: HomeStartPriority;
  starting: boolean;
  /** Why the last try failed, until something changes. */
  error: string | null;
};

const EMPTY: TaskDraft = {
  text: "",
  botId: null,
  priority: "normal",
  starting: false,
  error: null,
};

/**
 * The task being written. It lives here and not in the sheet, so closing the sheet by accident
 * loses no words, and a start in flight stays the only one when the sheet is opened again. It
 * belongs to one server, session and Space.
 */
let store: { scope: string; draft: TaskDraft } = { scope: "", draft: EMPTY };
let attempt: (HomeTaskAttempt & { words: string }) | null = null;
let sheetOpen = false;
const listeners = new Set<() => void>();

function currentScope(): string {
  return rpcQuery("tickets/list").queryKey.slice(0, 3).join("\n");
}

function update(change: Partial<TaskDraft>) {
  store = { scope: currentScope(), draft: { ...taskDraft(), ...change } };
  for (const listener of listeners) listener();
}

export function taskDraft(): TaskDraft {
  return store.scope === currentScope() ? store.draft : EMPTY;
}

/** Words that arrive with the sheet join what was still unsent. */
export function openTaskDraft(text?: string) {
  sheetOpen = true;
  const added = text?.trim();
  const { text: unsent, starting } = taskDraft();
  if (added && !starting && !unsent.includes(added))
    update({ text: unsent.trim() ? `${unsent.trimEnd()}\n${added}` : added, error: null });
}

/** Keeps the words. The next task's agent is picked afresh. */
export function closeTaskDraft() {
  sheetOpen = false;
  if (!taskDraft().starting) update({ ...EMPTY, text: taskDraft().text });
}

export function changeTaskDraft(change: Partial<Pick<TaskDraft, "text" | "botId" | "priority">>) {
  if (!taskDraft().starting) update({ ...change, error: null });
}

/** Starts the draft once, whatever is pressed meanwhile. True when it started; else see `error`. */
export async function startTaskDraft(): Promise<boolean> {
  const { text, botId, priority, starting } = taskDraft();
  if (starting || !text.trim() || !botId) return false;
  const scope = currentScope();
  // The same words tried again are the same task; anything else is a new one.
  const words = JSON.stringify([scope, text.trim(), botId, priority]);
  if (attempt?.words !== words) attempt = { words, nonce: newClientId() };
  const mine = attempt;
  update({ starting: true, error: null });
  /** Another account or Space keeps its own draft. */
  const settle = (draft: TaskDraft) => {
    if (currentScope() === scope) update(draft);
    else if (store.scope === scope) store = { scope, draft };
  };
  try {
    await sendTask({ text, botId, priority }, mine);
  } catch (error) {
    const message =
      error instanceof AiConsentBlocked
        ? null
        : errorText(error, t`Could not start the task. Try again.`);
    settle({ text, botId: sheetOpen ? botId : null, priority, starting: false, error: message });
    return false;
  }
  attempt = null;
  settle(EMPTY);
  hapticSuccess();
  void bestEffort(
    "refresh after starting a task",
    Promise.all([refreshRpcQueries("tickets/list"), refreshRpcQueries("runs/list")]),
  );
  return true;
}

async function sendTask(
  start: { text: string; botId: string; priority: HomeStartPriority },
  mine: HomeTaskAttempt,
) {
  const me = accountRpcQuery("me");
  const board = rpcQuery("tickets/list", { scope: "board" });
  const send = sendWith(await captureApiRequestContext());
  const readTasks = async () => (await queryClient.fetchQuery({ ...board, staleTime: 0 })).tickets;
  const task = await startHomeTask(start, mine, {
    labs: async () => (await queryClient.fetchQuery(me)).labs,
    turnOnTasks: async () => {
      queryClient.setQueryData(
        me.queryKey,
        await send("preferences/update", { labToggle: { feature: "board", enabled: true } }),
      );
      void bestEffort("refresh the account after turning tasks on", refreshRpcQueries("me"));
    },
    knownTasks: async () => queryClient.getQueryData(board.queryKey)?.tickets ?? readTasks(),
    readTasks,
    create: (input) => send("tickets/create", input),
    sendToChat: (input) => send("threads/send", input),
  });
  // Shows on Today now; the refresh that follows brings anything the agent did meanwhile.
  if (task)
    queryClient.setQueryData(
      board.queryKey,
      (last) =>
        last && { tickets: [task, ...last.tickets.filter((known) => known.id !== task.id)] },
    );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The draft behind the open sheet. `text` is what the sheet was opened with. */
export function useStartTask(text?: string): TaskDraft {
  useEffect(() => {
    openTaskDraft(text);
    return closeTaskDraft;
  }, [text]);
  return useSyncExternalStore(subscribe, taskDraft, taskDraft);
}
