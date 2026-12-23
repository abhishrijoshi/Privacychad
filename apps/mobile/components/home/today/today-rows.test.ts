import type { HomeTask, HomeTaskState, HomeTasks } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { DONE_SHOWN, todayRows } from "./today-rows";
import { taskStatus, todayHeadline, waitingWords } from "./today-words";

const task = (key: string, state: HomeTaskState, rest: Partial<HomeTask> = {}): HomeTask => ({
  key,
  state,
  title: `Task ${key}`,
  priority: "normal",
  botId: "bot-1",
  botName: "Scout",
  groupId: null,
  ticketId: key,
  runId: null,
  waitingMessageId: null,
  progress: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...rest,
});
const none: HomeTasks = { needsYou: [], working: [], waiting: [], done: [] };
const outline = (tasks: HomeTasks, allDone = false) =>
  todayRows(tasks, allDone).map((row) => `${row.kind} ${row.key}`);

describe("today's list", () => {
  it("leads with one filled card, then the rest, working before not started, then done", () => {
    expect(
      outline({
        needsYou: [task("a", "needs_you"), task("b", "needs_you")],
        working: [task("c", "working")],
        waiting: [task("d", "waiting")],
        done: [task("e", "done")],
      }),
    ).toEqual([
      "hero a",
      "ask b",
      "section section:working",
      "task c",
      "task d",
      "section section:done",
      "task e",
    ]);
  });

  it("does not head tasks nobody has started as being worked on", () => {
    expect(outline({ ...none, waiting: [task("d", "waiting")] })).toEqual([
      "section section:waiting",
      "task d",
    ]);
  });

  it("shows a few finished tasks until asked for all, and offers nothing when none is hidden", () => {
    const finished = (count: number) => ({
      ...none,
      done: Array.from({ length: count }, (_, index) => task(`${index}`, "done")),
    });
    const rows = todayRows(finished(DONE_SHOWN + 2), false);
    expect(rows.at(-1)).toEqual({ kind: "show_all", key: "show_all" });
    expect(rows.filter((row) => row.kind === "task")).toHaveLength(DONE_SHOWN);
    expect(
      outline(finished(DONE_SHOWN + 2), true).filter((row) => row.startsWith("task")),
    ).toHaveLength(DONE_SHOWN + 2);
    expect(outline(finished(DONE_SHOWN))).not.toContain("show_all show_all");
    expect(outline(none)).toEqual([]);
  });
});

describe("today's words", () => {
  it("counts what needs the person", () => {
    expect([0, 1, 2].map(todayHeadline)).toEqual([
      "Nothing needs you",
      "1 thing needs you",
      "2 things need you",
    ]);
  });

  it("gives a percent only when the agent reported one", () => {
    expect(taskStatus(task("a", "working", { progress: 50 }))).toBe("50% done");
    expect(taskStatus(task("a", "working"))).toBe("Scout is working on it");
    expect(taskStatus(task("a", "working", { botName: null }))).toBe("Working on it");
  });

  it("shows a recipient or an amount only when the waiting card holds it", () => {
    const waiting = task("a", "needs_you");
    expect(waitingWords(waiting, null)).toEqual({ title: "Task a", detail: null, amount: null });
    const send = {
      kind: "send",
      via: "Mail",
      channel: "email",
      to: "sam@example.com",
      subject: null,
      body: "Hello",
    } as const;
    expect(waitingWords(waiting, send).detail).toBe("To sam@example.com, by email");
    expect(waitingWords(waiting, { ...send, to: null }).detail).toBe("An email");
    expect(
      waitingWords(waiting, {
        kind: "pay",
        site: null,
        totalFrom: "page",
        pageTotal: null,
        more: null,
        total: "$12.00",
        items: [],
        button: null,
      }),
    ).toEqual({ title: "Task a", detail: null, amount: "$12.00" });
  });

  it("names a chat with no words of its own by its question", () => {
    const chat = task("a", "needs_you", { title: "" });
    const question = { kind: "question", text: "Which size?", detail: null } as const;
    expect(waitingWords(chat, question)).toMatchObject({ title: "Which size?", detail: null });
    expect(waitingWords(chat, null).title).toBe("Scout needs your answer");
  });
});
