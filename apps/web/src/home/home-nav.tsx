import type { HomeTask } from "@rakazo/core";
import { createContext, use } from "react";
import type { SettingsSection } from "../pages/shell/shell-overlay-url";

export const HOME_PATHS = {
  today: "/app/today",
  chats: "/app",
  screens: "/app/screens",
  calendar: "/app/calendar",
  browsers: "/app/browsers",
} as const;

export type HomeNav = {
  /** Opens the Add task dialog, over whichever page is showing. */
  openAddTask: (text?: string) => void;
  /** Shows Review for a task: beside the list on Today, else as a dialog. */
  openReview: (task: HomeTask) => void;
  closeReview: () => void;
  reviewing: HomeTask | null;
  /** Opens Settings on the account page, or on the page and provider named. */
  openSettings: (at?: { section: SettingsSection; provider?: string }) => void;
};

export const HomeNavContext = createContext<HomeNav | null>(null);

export function useHomeNav(): HomeNav {
  const nav = use(HomeNavContext);
  if (!nav) throw new Error("useHomeNav needs HomeLayout");
  return nav;
}
