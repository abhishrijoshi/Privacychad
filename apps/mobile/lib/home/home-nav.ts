import type { HomeTask } from "@rakazo/core";
import { createContext, use } from "react";

export type HomeTab = "today" | "chats" | "screens";

/** The one sheet that can be open over the tabs. */
export type HomeSheetState =
  | { kind: "add"; text?: string }
  | { kind: "review"; task: HomeTask }
  | { kind: "calendar" }
  | null;

export type HomeNav = {
  tab: HomeTab;
  setTab: (tab: HomeTab) => void;
  sheet: HomeSheetState;
  openAddTask: (text?: string) => void;
  openReview: (task: HomeTask) => void;
  openCalendar: () => void;
  closeSheet: () => void;
  /** Settings, behind the round letter. */
  openSettings: () => void;
  openSearch: () => void;
  /** The chat a task belongs to. */
  openChat: (task: Pick<HomeTask, "botId" | "botName" | "groupId">) => void;
  /** Where a task without an agent is given one. */
  openBoard: () => void;
  /** A tablet or unfolded window: rail on the side, Review beside the list instead of a sheet. */
  wide: boolean;
  /** Room to leave under scrolling content so the floating bar never covers it. */
  bottomRoom: number;
};

export const HomeNavContext = createContext<HomeNav | null>(null);

export function useHomeNav(): HomeNav {
  const nav = use(HomeNavContext);
  if (!nav) throw new Error("useHomeNav needs HomeShell");
  return nav;
}
