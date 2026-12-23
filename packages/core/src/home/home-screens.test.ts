import type { BotBrowser } from "@rakazo/contracts";
import { expect, it } from "vitest";
import {
  homeScreenStatus,
  homeScreens,
  homeScreenTitle,
  isHomeScreenOpen,
} from "./home-screens.js";
import type { HomeTask, HomeTasks } from "./home-tasks.js";

const none: HomeTasks = { needsYou: [], working: [], waiting: [], done: [] };
const task = (botId: string, patch: Partial<HomeTask> = {}): HomeTask => ({
  key: `ticket:${botId}`,
  state: "working",
  title: `Task of ${botId}`,
  priority: "normal",
  botId,
  botName: botId,
  groupId: null,
  ticketId: botId,
  runId: null,
  waitingMessageId: null,
  progress: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...patch,
});
const open = (botId: string, ...sites: string[]): BotBrowser => ({
  botId,
  open: true,
  tabs: sites.map((site, index) => ({ id: `0000000${index}`, title: `On ${site}`, site })),
});
const asleep = (botId: string, site: string): BotBrowser => ({
  botId,
  open: false,
  tabs: [{ id: null, title: "", site }],
});
const bots = (...ids: string[]) => ids.map((id) => ({ id, name: id }));

it("puts what needs the person first in Today's order, then work, then open before asleep", () => {
  const screens = homeScreens({
    browsers: [
      asleep("nap", "a.example"),
      open("rest", "b.example"),
      open("busy", "c.example", "d.example"),
      open("second", "e.example"),
      open("first", "f.example"),
    ],
    bots: bots("nap", "rest", "busy", "second", "first"),
    tasks: {
      ...none,
      needsYou: [task("first", { state: "needs_you" }), task("second", { state: "needs_you" })],
      // The same agent also has other work; what waits for the person wins.
      working: [task("first", { key: "ticket:other" }), task("busy", { progress: 50 })],
      waiting: [task("rest", { state: "waiting" })],
      done: [task("nap", { state: "done" })],
    },
  });
  expect(screens.map(({ botId, state }) => [botId, state])).toEqual([
    ["first", "needs_you"],
    ["second", "needs_you"],
    ["busy", "working"],
    ["rest", "idle"],
    ["nap", "idle"],
  ]);
  expect(screens[0]?.task?.key).toBe("ticket:first");
  expect(screens[2]).toMatchObject({ tab: { site: "c.example" }, tabCount: 2 });
  expect(screens.map(homeScreenStatus)).toEqual([
    { kind: "needs_you" },
    { kind: "needs_you" },
    { kind: "progress", percent: 50 },
    { kind: "site", site: "b.example" },
    { kind: "asleep" },
  ]);
  expect(screens.map(homeScreenTitle)).toEqual([
    "Task of first",
    "Task of second",
    "Task of busy",
    "On b.example",
    "a.example",
  ]);
  expect(screens.filter(isHomeScreenOpen)).toHaveLength(4);
});

it("leaves out agents with nothing to show, but keeps one whose tabs could not be read", () => {
  const screens = homeScreens({
    browsers: [
      { botId: "empty", open: true, tabs: [] },
      open("gone", "a.example"),
      { botId: "unread", open: false, unread: "busy", tabs: [] },
    ],
    bots: bots("empty", "unread"),
    tasks: { ...none, working: [task("empty")] },
  });
  expect(screens.map(({ botId, tab }) => [botId, tab])).toEqual([["unread", null]]);
  expect(isHomeScreenOpen(screens[0]!)).toBe(false);
});

it("goes by the agent's own status when no task says what it does", () => {
  const screens = homeScreens({
    browsers: [open("works", "a.example"), open("asks", "b.example")],
    bots: [
      { id: "works", name: "works", status: "running" },
      { id: "asks", name: "asks", status: "waiting_input" },
    ],
    tasks: none,
  });
  expect(screens.map(({ botId, state, task }) => [botId, state, task])).toEqual([
    ["asks", "needs_you", null],
    ["works", "working", null],
  ]);
  expect(homeScreenStatus(screens[1]!)).toEqual({ kind: "working" });
});
