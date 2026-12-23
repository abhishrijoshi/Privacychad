import type { BotBrowser } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { homeScreens } from "./home-screens.js";
import type { HomeTask, HomeTasks } from "./home-tasks.js";

const browser = (botId: string, sites: string[]): BotBrowser => ({
  botId,
  open: true,
  tabs: sites.map((site) => ({ id: "ABCDEF01", title: site, site })),
});
const task = (key: string, botId: string) => ({ key, botId }) as HomeTask;

it("puts the agent that needs the person first and names no agent it does not know", () => {
  const tasks: HomeTasks = {
    needsYou: [task("ticket:2", "b")],
    working: [task("ticket:1", "a"), task("ticket:3", "b")],
    waiting: [],
    done: [],
  };
  const screens = homeScreens({
    browsers: [
      browser("idle", []),
      browser("a", ["one"]),
      browser("b", ["two", "x"]),
      browser("gone", ["z"]),
    ],
    bots: ["idle", "a", "b"].map((id) => ({ id, name: id.toUpperCase() })),
    tasks,
  });
  expect(
    screens.map(({ botId, state, task: shown, tabCount }) => [botId, state, shown?.key, tabCount]),
  ).toEqual([
    ["b", "needs_you", "ticket:2", 2],
    ["a", "working", "ticket:1", 1],
    ["idle", "idle", undefined, 0],
  ]);
});
