import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, BotBrowser, BotBrowserTab } from "@rakazo/contracts";
import { followStream, isRunWorking } from "@rakazo/core";
import { allBrowsersSummary, botBrowserStatus, browserTabName } from "@rakazo/i18n/browser-tabs";
import { bestEffort } from "@rakazo/logging/best-effort";
import {
  BotAvatar,
  Button,
  buttonVariants,
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  parseBotAvatar,
  SectionHeading,
  Skeleton,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronUp, Globe } from "lucide-react";
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { IconTooltip } from "../../components/IconTooltip";
import { Notice } from "../../components/Notice";
import { WindowChrome } from "../../components/WindowChrome";
import { botComputerPath } from "../../lib/computers/open-browser";
import { desktopBridge } from "../../lib/platform/desktop";
import { useSpaceQueries } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
import { errorText } from "../../lib/query/user-error";
import { useNearViewport } from "../../lib/use-near-viewport";
import { useAppRail } from "../shell/app-rail";

/** A closed section shows this many tabs on a phone, and twice as many where they fit. */
const PREVIEW_TABS = 2;

/** Every bot's browser in one place, each in the bot's own color. */
export function AllBrowsersPage() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // From md up the rail holds the window controls and the way back to chats.
  const rail = useAppRail();
  const queries = useSpaceQueries();
  const browsersQuery = useQuery({
    ...queries.computer.browsers.queryOptions(),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const botsQuery = useQuery({
    ...queries.bots.list.queryOptions(),
    refetchOnWindowFocus: "always",
  });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  useEffect(
    () =>
      followStream(
        (signal) => queries.notifications.subscribe.call(undefined, { signal }),
        (frame) => {
          if (frame.type === "runs") void spaceChanged("runs", queryClient);
          if (frame.type === "runs" || frame.type === "roster")
            void queryClient.invalidateQueries({ queryKey: queries.bots.list.key() });
        },
      ),
    [queryClient, queries],
  );

  const bots = new Map(botsQuery.data?.map((bot) => [bot.id, bot]));
  const browsers = browsersQuery.data?.filter((browser) => bots.has(browser.botId));
  const loadFailed = browsersQuery.error ?? botsQuery.error;
  const loading = !loadFailed && !(browsersQuery.data && botsQuery.data);

  async function openTab(bot: Bot, tab: BotBrowserTab) {
    if (tab.id) {
      const answer = await bestEffort(
        "open a tab from All browsers",
        queries.computer.openBrowserTab.call({ botId: bot.id, tabId: tab.id }),
      );
      // The bot reads the tab in front, so it is never switched under it.
      if (!answer?.opened && isRunWorking(bot.status))
        toast.info(t`${bot.name} is working, so its browser stays on its own tab.`);
    }
    navigate(botComputerPath(bot.id));
  }

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <header className="app-drag flex items-center gap-1 border-b px-3 py-2.5 sm:px-4">
        {desktopBridge() ? <WindowChrome besideRail={rail} /> : null}
        <IconTooltip label={t`Back`}>
          <Link
            to="/app"
            aria-label={t`Back`}
            className={buttonVariants({
              variant: "ghost",
              size: "icon",
              className: "app-no-drag text-muted-foreground",
            })}
          >
            <ChevronLeft className="rtl:rotate-180" />
          </Link>
        </IconTooltip>
        <div className="min-w-0">
          <SectionHeading as="h2" className="text-body">
            <Trans>All browsers</Trans>
          </SectionHeading>
          <p className="min-h-4 truncate text-label text-muted-foreground">
            {!browsers || loading ? null : expandedId && browsers.length ? (
              <Trans>Tap a tab to open it</Trans>
            ) : (
              allBrowsersSummary(browsers)
            )}
          </p>
        </div>
      </header>
      <main className="rk-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 p-3 sm:p-4">
          {loadFailed && !browsers?.length ? (
            <Notice tone="error">{errorText(loadFailed, t`Could not load the browsers.`)}</Notice>
          ) : loading ? (
            [0, 1, 2].map((index) => <Skeleton key={index} className="h-48 rounded-2xl" />)
          ) : browsers?.length ? (
            browsers.map((browser) => {
              const bot = bots.get(browser.botId)!;
              return (
                <BrowserSection
                  key={bot.id}
                  bot={bot}
                  browser={browser}
                  expanded={expandedId === bot.id}
                  collapsed={expandedId !== null && expandedId !== bot.id}
                  onToggle={() => setExpandedId(expandedId === bot.id ? null : bot.id)}
                  onOpenTab={(tab) => void openTab(bot, tab)}
                  onOpenBrowser={() => navigate(botComputerPath(bot.id))}
                />
              );
            })
          ) : (
            <Empty className="mt-16">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Globe />
                </EmptyMedia>
                <EmptyTitle>
                  <Trans>No browsers yet</Trans>
                </EmptyTitle>
                <EmptyDescription>
                  <Trans>When an agent opens a website, its tabs show here.</Trans>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </main>
    </div>
  );
}

function BrowserSection({
  bot,
  browser,
  expanded,
  collapsed,
  onToggle,
  onOpenTab,
  onOpenBrowser,
}: {
  bot: Bot;
  browser: BotBrowser;
  expanded: boolean;
  /** Another section is open, so this one keeps only its name. */
  collapsed: boolean;
  onToggle: () => void;
  onOpenTab: (tab: BotBrowserTab) => void;
  onOpenBrowser: () => void;
}) {
  const contentId = `browser-tabs-${bot.id}`;
  const working = isRunWorking(bot.status);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const tabs = expanded ? browser.tabs : collapsed ? [] : browser.tabs.slice(0, PREVIEW_TABS * 2);
  return (
    <section
      aria-label={bot.name}
      data-testid="browser-section"
      data-open={browser.open}
      // The one place a hue belongs here: whose browser it is.
      style={{ "--bot": parseBotAvatar(bot.color, bot.id).color } as CSSProperties}
      className="relative shrink-0 rounded-2xl border border-[color-mix(in_oklab,var(--bot)_45%,transparent)] bg-[color-mix(in_oklab,var(--bot)_9%,var(--background))] p-3"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={onToggle}
        className={cn(
          "flex w-full min-w-0 items-center gap-2.5 rounded-lg text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
          // Closed, the whole section opens it, thumbnails included.
          !expanded && "after:absolute after:inset-0 after:rounded-2xl",
        )}
      >
        <BotAvatar
          avatarSet={bot.avatarSet}
          color={bot.color}
          identity={bot.id}
          size={32}
          status={bot.status}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium">{bot.name}</span>
          <span className="block truncate text-label text-[color-mix(in_oklab,var(--bot)_60%,var(--foreground))]">
            {botBrowserStatus(browser, working)}
          </span>
        </span>
        <Chevron
          size={18}
          strokeWidth={1.75}
          aria-hidden="true"
          className="shrink-0 text-muted-foreground"
        />
      </button>
      <div id={contentId} hidden={!expanded && tabs.length === 0}>
        {tabs.length > 0 ? (
          <ul
            className={cn(
              "mt-3 grid gap-3",
              expanded ? "grid-cols-2 md:grid-cols-3" : "grid-cols-2 md:grid-cols-4",
            )}
          >
            {tabs.map((tab, index) => {
              const name = browserTabName(tab);
              const body = (
                <>
                  <TabPicture bot={bot} tab={tab} open={browser.open} />
                  <span
                    className={cn(
                      "mt-1.5 block truncate text-label",
                      browser.open ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {name}
                  </span>
                </>
              );
              return (
                <li
                  // A browser's last tabs have no id of their own, and never reorder.
                  key={tab.id ?? index}
                  className={cn(
                    "min-w-0",
                    !expanded && index >= PREVIEW_TABS && "hidden md:list-item",
                  )}
                >
                  {expanded ? (
                    <button
                      type="button"
                      title={tab.site || undefined}
                      onClick={() => onOpenTab(tab)}
                      className="block w-full min-w-0 rounded-lg text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {body}
                    </button>
                  ) : (
                    body
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
        {expanded ? (
          <Button
            variant="outline"
            size="lg"
            className="mt-3 w-full bg-transparent"
            onClick={onOpenBrowser}
          >
            <Trans>Open {bot.name}'s browser</Trans>
          </Button>
        ) : null}
      </div>
    </section>
  );
}

/** A still of the tab, read once it scrolls near and kept only while this page is open. */
function TabPicture({ bot, tab, open }: { bot: Bot; tab: BotBrowserTab; open: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNearViewport(ref);
  const queries = useSpaceQueries();
  const { data, refetch } = useQuery({
    ...queries.computer.browserTabImage.queryOptions({
      input: { botId: bot.id, tabId: tab.id ?? "" },
    }),
    enabled: near && open && tab.id !== null,
    staleTime: 15_000,
    gcTime: 0,
    refetchOnMount: "always",
  });
  // A tab that was never in front may draw too late for the first still.
  const undrawn = data !== undefined && !data.image;
  const askedAgain = useRef(false);
  useEffect(() => {
    if (!undrawn || askedAgain.current) return;
    askedAgain.current = true;
    void refetch();
  }, [undrawn, refetch]);
  return (
    <span
      ref={ref}
      className={cn(
        "flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-lg border bg-card text-muted-foreground",
        !open && "opacity-55 grayscale",
      )}
    >
      {data?.image ? (
        <img src={data.image} alt="" className="size-full object-cover object-top" />
      ) : (
        <Globe size={20} strokeWidth={1.5} aria-hidden="true" />
      )}
    </span>
  );
}
