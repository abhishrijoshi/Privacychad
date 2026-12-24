import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Globe, Plus, Search, Settings } from "lucide-react";
import { Suspense, useDeferredValue, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { PAGE_PARAM } from "../lib/pages/pages";
import { desktopBridge } from "../lib/platform/desktop";
import { lazyComponent } from "../lib/platform/preload-recovery";
import { useSpaceQueries } from "../lib/query/query";
import { useEventListener } from "../lib/use-event-listener";
import { isApplePlatform, shellShortcut } from "../pages/shell/shell-shortcuts";
import { HOME_PATHS, useHomeNav } from "./home-nav";

const CommandPalette = lazyComponent(() =>
  import("../pages/shell/command-palette").then((module) => module.CommandPalette),
);

/** The chats' own search box, opened from Today by its button or the same Cmd/Ctrl+K. */
export function TodaySearch({ bots }: { bots: Bot[] }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  useEventListener(window, "keydown", (event) => {
    if (event.defaultPrevented) return;
    const host = { desktop: Boolean(desktopBridge()), apple: isApplePlatform() };
    if (shellShortcut(event, host)?.type !== "command-menu") return;
    event.preventDefault();
    setOpen((current) => !current);
  });
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t`Search`}
        className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-(--h-quiet)"
      >
        <Search size={23} strokeWidth={1.9} aria-hidden="true" />
      </button>
      {open ? (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <SearchPalette bots={bots} onClose={() => setOpen(false)} />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </>
  );
}

function SearchPalette({ bots, onClose }: { bots: Bot[]; onClose: () => void }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const nav = useHomeNav();
  const queries = useSpaceQueries();
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim());
  const pages = useQuery({
    ...queries.pages.list.queryOptions({ input: query ? { query } : {} }),
    placeholderData: (previous) => previous,
  });
  return (
    <CommandPalette
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      bots={bots}
      onSelectBot={(id) => navigate(`/app/${id}`)}
      pages={pages.data?.items.filter((page) => page.groupId || page.botId)}
      onSearchChange={setSearch}
      onSelectPage={(page) => {
        const chat = page.groupId ? `/app/g/${page.groupId}` : `/app/${page.botId}`;
        navigate(`${chat}?${PAGE_PARAM}=${encodeURIComponent(page.id)}`);
      }}
      actions={[
        { id: "add-task", label: t`Add task`, icon: Plus, onSelect: () => nav.openAddTask() },
        {
          id: "all-browsers",
          label: t`All browsers`,
          icon: Globe,
          onSelect: () => navigate(HOME_PATHS.browsers),
        },
        { id: "settings", label: t`Settings`, icon: Settings, onSelect: () => nav.openSettings() },
      ]}
    />
  );
}
