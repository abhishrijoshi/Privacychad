import type { Bot, BotBrowser, BotBrowserTab } from "@rakazo/contracts";
import { isRunWaitingOnUser, isRunWorking } from "../runs/run-state.js";
import type { HomeTask, HomeTasks } from "./home-tasks.js";

export type HomeScreenState = "needs_you" | "working" | "idle";

/** What one agent's browser shows: the tab in front, and the task it is open for. */
export type HomeScreen = {
  botId: string;
  botName: string;
  /** Null when its tabs could not be read. A tab without an id is one a closed browser left. */
  tab: BotBrowserTab | null;
  tabCount: number;
  /** The task that waits for the person, else the one being worked on. */
  task: HomeTask | null;
  state: HomeScreenState;
};

const STATE_ORDER: Record<HomeScreenState, number> = { needs_you: 0, working: 1, idle: 2 };

/** Open now. Otherwise the tab is the last one its browser had before it closed. */
export function isHomeScreenOpen(screen: HomeScreen): boolean {
  return screen.tab !== null && screen.tab.id !== null;
}

/**
 * One screen per agent that has a browser to show: those that need the person first, then those at
 * work, then the rest with open ones first. An agent outside the Space `tasks` was read from has no
 * task here, so its own `status`, when given, says whether it works.
 */
export function homeScreens({
  browsers,
  bots,
  tasks,
}: {
  browsers: readonly BotBrowser[];
  bots: readonly (Pick<Bot, "id" | "name"> & Partial<Pick<Bot, "status">>)[];
  tasks: HomeTasks;
}): HomeScreen[] {
  const byId = new Map(bots.map((bot) => [bot.id, bot]));
  // Today's own order, so the first screen belongs to the first task there.
  const current = [...tasks.needsYou, ...tasks.working];
  return browsers
    .flatMap((browser) => {
      const bot = byId.get(browser.botId);
      const tab = browser.tabs[0] ?? null;
      if (!bot || (!tab && !browser.unread)) return [];
      const at = current.findIndex((task) => task.botId === bot.id);
      const task = current[at] ?? null;
      const state: HomeScreenState =
        task?.state === "needs_you" || (!task && isRunWaitingOnUser(bot.status))
          ? "needs_you"
          : task || isRunWorking(bot.status)
            ? "working"
            : "idle";
      const screen: HomeScreen = {
        botId: bot.id,
        botName: bot.name,
        tab,
        tabCount: browser.tabs.length,
        task,
        state,
      };
      return [{ screen, rank: at < 0 ? current.length : at }];
    })
    .sort(
      (left, right) =>
        STATE_ORDER[left.screen.state] - STATE_ORDER[right.screen.state] ||
        left.rank - right.rank ||
        Number(isHomeScreenOpen(right.screen)) - Number(isHomeScreenOpen(left.screen)),
    )
    .map(({ screen }) => screen);
}

/** The task's words, else the page's own title, else its site. */
export function homeScreenTitle(screen: HomeScreen): string {
  return screen.task?.title || screen.tab?.title || screen.tab?.site || screen.botName;
}

/** What the line under the title says; each surface words it. */
export type HomeScreenStatus =
  | { kind: "needs_you" | "working" | "asleep" }
  | { kind: "progress"; percent: number }
  | { kind: "site"; site: string };

export function homeScreenStatus(screen: HomeScreen): HomeScreenStatus {
  if (screen.state === "needs_you") return { kind: "needs_you" };
  if (screen.state === "working")
    return typeof screen.task?.progress === "number"
      ? { kind: "progress", percent: screen.task.progress }
      : { kind: "working" };
  return isHomeScreenOpen(screen)
    ? { kind: "site", site: screen.tab?.site ?? "" }
    : { kind: "asleep" };
}
