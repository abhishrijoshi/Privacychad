import type { Bot, BotBrowser, BotBrowserTab } from "@rakazo/contracts";
import type { HomeTask, HomeTasks } from "./home-tasks.js";

export type HomeScreen = {
  botId: string;
  botName: string;
  /** The tab in front. */
  tab: BotBrowserTab | null;
  tabCount: number;
  task: HomeTask | null;
  state: "needs_you" | "working" | "idle";
};

const STATE_ORDER: Record<HomeScreen["state"], number> = { needs_you: 0, working: 1, idle: 2 };

/** One screen per agent with a browser, the ones that need the person first. */
export function homeScreens({
  browsers,
  bots,
  tasks,
}: {
  browsers: readonly BotBrowser[];
  bots: readonly Pick<Bot, "id" | "name">[];
  tasks: HomeTasks;
}): HomeScreen[] {
  const names = new Map(bots.map((bot) => [bot.id, bot.name]));
  return browsers
    .flatMap((browser): HomeScreen[] => {
      const botName = names.get(browser.botId);
      if (botName === undefined) return [];
      const mine = (task: HomeTask) => task.botId === browser.botId;
      const waiting = tasks.needsYou.find(mine);
      const working = tasks.working.find(mine);
      return [
        {
          botId: browser.botId,
          botName,
          tab: browser.tabs[0] ?? null,
          tabCount: browser.tabs.length,
          task: waiting ?? working ?? null,
          state: waiting ? "needs_you" : working ? "working" : "idle",
        },
      ];
    })
    .sort((left, right) => STATE_ORDER[left.state] - STATE_ORDER[right.state]);
}
