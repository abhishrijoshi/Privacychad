import "./home.css";
import type { WorkspaceAppDescriptor } from "@rakazo/contracts";
import type { HomeTask } from "@rakazo/core";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { lazyOverlay } from "../components/ErrorBoundary";
import { uiDesignPreference } from "../lib/preferences/ui-design";
import { AppRailLayout } from "../pages/shell/app-rail";
import { readShellOverlay, searchString, withShellOverlay } from "../pages/shell/shell-overlay-url";
import { HomeLive } from "./HomeLive";
import type { HomeNav } from "./home-nav";
import { HOME_PATHS, HomeNavContext } from "./home-nav";
import { HomeMenu } from "./menu";
import { onChatPage } from "./menu-paths";
import { ReviewDialog } from "./today-review";
import { useWideWindow } from "./use-wide-window";

const AddTask = lazyOverlay(() => import("./AddTaskDialog").then((module) => module.AddTaskDialog));

/**
 * The frame around every page under /app. In the Today design it draws the left menu and the Add
 * task and Review layers; in the classic one it is the app rail alone. The tree stays the same, so
 * switching the design in Settings changes the frame without losing the page inside it.
 */
export function HomeLayout({ apps }: { apps: readonly WorkspaceAppDescriptor[] }) {
  const home = uiDesignPreference.use() === "home";
  const location = useLocation();
  const { pathname } = location;
  const wide = useWideWindow();
  const openSettings = useOpenSettings();
  // Both belong to the page they were opened on, so moving to another one closes them.
  const [adding, setAdding] = useState<{ text?: string; on: string } | null>(null);
  const [review, setReview] = useState<{ task: HomeTask; on: string } | null>(null);
  const reviewing = review?.on === pathname ? review.task : null;
  const nav = useMemo<HomeNav>(
    () => ({
      openAddTask: (text) => {
        setReview(null);
        setAdding({ text, on: pathname });
      },
      openReview: (task) => setReview({ task, on: pathname }),
      closeReview: () => setReview(null),
      reviewing,
      openSettings,
    }),
    [pathname, reviewing, openSettings],
  );
  // Today draws Review beside its list when there is room for both.
  const reviewInDialog = reviewing && !(wide && pathname === HOME_PATHS.today);
  return (
    <HomeNavContext value={home ? nav : null}>
      <AppRailLayout apps={apps} menu={home ? <HomeMenu apps={apps} /> : undefined} />
      {home ? (
        <>
          {onChatPage(pathname) ? null : <HomeLive />}
          {adding?.on === pathname ? (
            <Suspense fallback={null}>
              <AddTask text={adding.text} onClose={() => setAdding(null)} />
            </Suspense>
          ) : null}
          {reviewInDialog ? (
            <ReviewDialog task={reviewing} onClose={() => setReview(null)} />
          ) : null}
        </>
      ) : null}
    </HomeNavContext>
  );
}

/**
 * Settings opens over the chats, which own it. Opened from another page, closing it goes back
 * there instead of leaving the person in a chat they did not open.
 */
function useOpenSettings() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const overlayOpen = readShellOverlay(params) !== null;
  const back = useRef<{ to: string; settingsAt: string | null } | null>(null);
  const here = useRef({ pathname, search });
  here.current = { pathname, search };
  useEffect(() => {
    const pending = back.current;
    if (!pending) return;
    if (overlayOpen) {
      pending.settingsAt = pathname;
      return;
    }
    back.current = null;
    // Another chat or page opened from Settings is where they want to be.
    if (pending.settingsAt === pathname && !search) navigate(pending.to, { replace: true });
  }, [overlayOpen, pathname, search, navigate]);
  return useMemo(
    (): HomeNav["openSettings"] => (at) => {
      const { pathname, search } = here.current;
      const settings = {
        kind: "settings",
        section: at?.section ?? "account",
        spaceId: null,
        provider: at?.provider,
      } as const;
      if (onChatPage(pathname)) {
        const next = withShellOverlay(new URLSearchParams(search), settings);
        navigate({ pathname, search: searchString(next) }, { replace: true });
        return;
      }
      back.current = { to: pathname + search, settingsAt: null };
      navigate({
        pathname: HOME_PATHS.chats,
        search: searchString(withShellOverlay(new URLSearchParams(), settings)),
      });
    },
    [navigate],
  );
}
