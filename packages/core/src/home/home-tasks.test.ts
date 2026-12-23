import type { RunActivityRow, Ticket } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { buildHomeTasks, HOME_DONE_MS } from "./home-tasks.js";

const NOW = Date.parse("2027-01-10T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MINUTE = 60_000;

const ticket = (id: string, patch: Partial<Ticket> = {}): Ticket => ({
  id,
  boardId: "board",
  spaceId: "space",
  number: 1,
  ref: "RAK-1",
  title: `Task ${id}`,
  description: null,
  status: "todo",
  priority: "normal",
  assigneeBotId: "bot-1",
  createdByBotId: null,
  createdByUserId: "user",
  createdAt: ago(60 * MINUTE),
  updatedAt: ago(30 * MINUTE),
  completedAt: null,
  progress: null,
  archivedAt: null,
  ...patch,
});

const run = (runId: string, patch: Partial<RunActivityRow> = {}): RunActivityRow => ({
  runId,
  botId: "bot-1",
  botName: "First",
  groupId: null,
  groupName: null,
  threadId: `thread-${runId}`,
  status: "running",
  trigger: "user",
  notificationsEnabled: true,
  promptSnippet: `Ask ${runId}`,
  agentMessage: null,
  updatedAt: ago(5 * MINUTE),
  ...patch,
});
const taskRun = (runId: string, patch: Partial<RunActivityRow> = {}) =>
  run(runId, { trigger: "tickets", promptSnippet: "", ...patch });

function build(input: Partial<Parameters<typeof buildHomeTasks>[0]>) {
  const tasks = buildHomeTasks({
    tickets: [],
    active: [],
    recent: [],
    botNames: new Map([["bot-1", "First"]]),
    now: NOW,
    ...input,
  });
  const keys = (list: { key: string }[]) => list.map((task) => task.key);
  return {
    tasks,
    keys: {
      needsYou: keys(tasks.needsYou),
      working: keys(tasks.working),
      waiting: keys(tasks.waiting),
      done: keys(tasks.done),
    },
  };
}

describe("buildHomeTasks", () => {
  it("puts each task under what it means for the person", () => {
    const { keys, tasks } = build({
      tickets: [
        ticket("todo"),
        ticket("doing", { status: "doing", progress: 40 }),
        ticket("blocked", { status: "blocked", progress: 60 }),
        ticket("review", { status: "review" }),
        ticket("done", { status: "done", completedAt: ago(MINUTE) }),
        ticket("dropped", { status: "closed", completedAt: ago(MINUTE) }),
        ticket("archived", { status: "doing", archivedAt: ago(MINUTE) }),
      ],
    });
    expect(keys).toEqual({
      needsYou: ["ticket:blocked", "ticket:review"],
      working: ["ticket:doing"],
      waiting: ["ticket:todo"],
      done: ["ticket:done"],
    });
    expect(tasks.working[0]).toMatchObject({ progress: 40, botName: "First" });
    expect(tasks.needsYou[0]?.progress).toBeNull();
  });

  it("shows urgent work first, then the newest", () => {
    const { keys } = build({
      tickets: [
        ticket("old", { updatedAt: ago(9 * MINUTE) }),
        ticket("low", { priority: "low", updatedAt: ago(MINUTE) }),
        ticket("urgent", { priority: "urgent", updatedAt: ago(20 * MINUTE) }),
        ticket("new", { updatedAt: ago(2 * MINUTE) }),
      ],
    });
    expect(keys.waiting).toEqual(["ticket:urgent", "ticket:new", "ticket:old", "ticket:low"]);
  });

  it("joins a run to the task it names, even when its agent has two", () => {
    const { keys, tasks } = build({
      tickets: [ticket("a"), ticket("b")],
      active: [
        taskRun("r", { ticketId: "b", status: "waiting_input", waitingMessageId: "card" }),
        taskRun("s", { ticketId: "a" }),
      ],
    });
    expect(keys).toMatchObject({ needsYou: ["ticket:b"], working: ["ticket:a"], waiting: [] });
    expect(tasks.needsYou[0]).toMatchObject({ runId: "r", waitingMessageId: "card" });
  });

  it("shows a task once, by its question, when two runs work on it", () => {
    const { keys, tasks } = build({
      tickets: [ticket("a")],
      active: [
        taskRun("working", { ticketId: "a" }),
        taskRun("asking", { ticketId: "a", status: "waiting_input", waitingMessageId: "card" }),
      ],
    });
    expect(keys).toEqual({ needsYou: ["ticket:a"], working: [], waiting: [], done: [] });
    expect(tasks.needsYou[0]?.runId).toBe("asking");
  });

  it("guesses a run's task on an older server only when its agent has one open", () => {
    const active = [taskRun("r")];
    expect(build({ tickets: [ticket("a")], active }).keys.working).toEqual(["ticket:a"]);
    expect(build({ tickets: [ticket("a"), ticket("b")], active }).keys).toMatchObject({
      working: [],
      waiting: ["ticket:a", "ticket:b"],
    });
    // A server that knows the run's task is gone says null, so nothing is guessed.
    expect(
      build({ tickets: [ticket("a")], active: [taskRun("r", { ticketId: null })] }).keys.waiting,
    ).toEqual(["ticket:a"]);
  });

  it("keeps a question from a finished task, under that task's name", () => {
    const { tasks } = build({
      tickets: [ticket("a", { status: "done", completedAt: ago(MINUTE) })],
      active: [
        taskRun("r", { ticketId: "a", status: "waiting_takeover", waitingMessageId: "card" }),
      ],
    });
    expect(tasks.needsYou).toEqual([
      expect.objectContaining({ key: "run:r", title: "Task a", ticketId: "a" }),
    ]);
    expect(tasks.done).toHaveLength(1);
  });

  it("drops what finished more than a day ago, tasks and chats alike", () => {
    const { keys } = build({
      tickets: [
        ticket("yesterday", { status: "done", completedAt: ago(HOME_DONE_MS + 1) }),
        ticket("today", { status: "done", completedAt: ago(HOME_DONE_MS - MINUTE) }),
      ],
      recent: [
        run("old", { status: "completed", updatedAt: ago(HOME_DONE_MS + 1) }),
        run("fresh", { status: "completed", updatedAt: ago(MINUTE) }),
        run("failed", { status: "failed", updatedAt: ago(MINUTE) }),
      ],
    });
    expect(keys.done).toEqual(["run:fresh", "ticket:today"]);
  });

  it("shows a chat once, and leaves out background work that has no words", () => {
    const { keys, tasks } = build({
      active: [run("live", { threadId: "chat" }), run("silent", { promptSnippet: "" })],
      recent: [run("earlier", { threadId: "chat", status: "completed" })],
    });
    expect(keys).toEqual({ needsYou: [], working: ["run:live"], waiting: [], done: [] });
    expect(tasks.working[0]?.title).toBe("Ask live");
  });
});
