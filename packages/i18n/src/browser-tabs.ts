import { plural, t } from "@lingui/core/macro";
import type { BotBrowser, BotBrowserTab } from "@rakazo/contracts";

/** What the All browsers row and page say under their name. */
export function allBrowsersSummary(browsers: readonly BotBrowser[]): string {
  const open = browsers.reduce(
    (count, browser) => count + (browser.open ? browser.tabs.length : 0),
    0,
  );
  const agents = plural(browsers.length, { one: "# agent", other: "# agents" });
  const tabs = open
    ? plural(open, { one: "# tab open", other: "# tabs open" })
    : browsers.some((browser) => browser.unread)
      ? t`tabs could not be read`
      : t`no tabs open`;
  return t`${agents}, ${tabs}`;
}

/** One agent's line: how many tabs it has open now, or left open when its browser closed. */
export function botBrowserStatus(browser: BotBrowser, working: boolean): string {
  const count = browser.tabs.length;
  if (browser.unread === "old_computer") return t`Restart its computer to see its tabs`;
  if (browser.unread) return t`Could not read its tabs just now`;
  if (count === 0) return working ? t`No tabs, working now` : t`No tabs`;
  if (!browser.open)
    return plural(count, { one: "Asleep: last tab", other: "Asleep: last # tabs" });
  const tabs = plural(count, { one: "# tab", other: "# tabs" });
  return working ? t`${tabs}, working now` : tabs;
}

export function browserTabName(tab: BotBrowserTab): string {
  return tab.title || tab.site || t`Untitled tab`;
}
