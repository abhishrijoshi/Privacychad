import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { Bot, BotBrowser } from "@rakazo/contracts";
import type { HomeScreen } from "@rakazo/core";
import { followStream, homeScreens } from "@rakazo/core";
import { botBrowserStatus, browserTabName } from "@rakazo/i18n/browser-tabs";
import { BotAvatar } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Notice } from "../components/Notice";
import { botComputerPath } from "../lib/computers/open-browser";
import { useSpaceQueries } from "../lib/query/query";
import { spaceChanged } from "../lib/query/space-changes";
import { errorText } from "../lib/query/user-error";
import { HOME_PATHS, useHomeNav } from "./home-nav";
import { ScreenPicture } from "./screens-picture";
import { useHomeData } from "./use-home-data";
import "./parts.css";

type Shown = { screen: HomeScreen; bot: Bot; browser: BotBrowser };

/** What each agent's screen shows now, the ones that need the person first. */
export function ScreensPage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const { tasks, bots, loading: tasksLoading } = useHomeData();
  const query = useQuery({
    ...queries.computer.browsers.queryOptions(),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  useEffect(
    () =>
      followStream(
        (signal) => queries.notifications.subscribe.call(undefined, { signal }),
        (frame) => {
          if (frame.type === "runs") void spaceChanged("runs", client);
        },
      ),
    [client, queries],
  );

  const browsers = query.data ?? [];
  const shown = homeScreens({ browsers, bots, tasks }).flatMap((screen): Shown[] => {
    const bot = bots.find(({ id }) => id === screen.botId);
    const browser = browsers.find(({ botId }) => botId === screen.botId);
    // An agent with no tab has no screen, unless its tabs just could not be read.
    return bot && browser && (screen.tab || browser.unread) ? [{ screen, bot, browser }] : [];
  });
  const open = shown.filter(({ screen, browser }) => browser.open && screen.tab).length;
  const loading = !query.error && (!query.data || (tasksLoading && !bots.length));
  const first = shown.find(({ screen }) => screen.state === "needs_you" && screen.task);
  const rest = shown.filter((item) => item !== first);

  return (
    <main className="h-page rk-scroll h-full min-h-0 min-w-0 overflow-y-auto">
      <div className="mx-auto w-full max-w-7xl px-4 pt-7 pb-10 sm:px-8">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            <p className="h-soft text-body-lg font-medium">{t`Live now`}</p>
            <h1 className="text-display font-semibold">
              {loading || (query.error && !query.data)
                ? t`Screens`
                : open
                  ? plural(open, { one: "# screen open", other: "# screens open" })
                  : t`No screens open`}
            </h1>
          </div>
          <Link to={HOME_PATHS.browsers} className="hp-link h-soft text-body-lg">
            <Globe size={18} aria-hidden="true" />
            {t`All browsers`}
          </Link>
        </header>
        {query.error ? (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Notice tone="error">{errorText(query.error, t`Could not load the screens.`)}</Notice>
            <button
              type="button"
              className="hp-button text-body-lg"
              data-size="small"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {t`Try again`}
            </button>
          </div>
        ) : null}
        {loading ? (
          <div
            role="status"
            aria-label={t`Loading`}
            className="grid grid-cols-[repeat(auto-fill,minmax(min(15rem,100%),1fr))] gap-3"
          >
            {[0, 1, 2, 3].map((index) => (
              <span key={index} className="hp-blank h-52" />
            ))}
          </div>
        ) : !shown.length && query.data ? (
          <p className="h-card h-soft px-6 py-10 text-center text-body-lg">
            {t`When an agent opens a website, you can watch it here.`}
          </p>
        ) : null}
        {first ? <NeedsYou {...first} /> : null}
        {rest.length ? (
          <ul className="grid grid-cols-1 gap-3 min-[30rem]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {rest.map((item) => (
              <li key={item.bot.id} className="min-w-0">
                <Tile {...item} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </main>
  );
}

function Face({ bot, size }: { bot: Bot; size: number }) {
  return (
    <span aria-hidden="true" className="shrink-0">
      <BotAvatar
        avatarSet={bot.avatarSet}
        color={bot.color}
        identity={bot.id}
        size={size}
        activity="idle"
      />
    </span>
  );
}

function NeedsYou({ screen, bot, browser }: Shown) {
  const { t } = useLingui();
  const { openReview } = useHomeNav();
  const { task, tab } = screen;
  const title = task?.title || (tab ? browserTabName(tab) : bot.name);
  return (
    <section
      aria-label={t`${bot.name} needs you: ${title}`}
      className="hp-hero mb-3 grid gap-x-6 p-2 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"
    >
      <Link
        to={botComputerPath(bot.id)}
        aria-label={t`Watch ${bot.name}’s screen`}
        className="hp-screen block min-w-0"
      >
        <ScreenPicture browser={browser} tab={tab} live />
      </Link>
      <div className="flex min-w-0 flex-col justify-center gap-3 px-3 pt-4 pb-3 md:pe-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <Face bot={bot} size={36} />
          <span className="min-w-0 flex-1 wrap-anywhere text-body-lg font-semibold">
            {bot.name}
          </span>
          <span className="hp-hero-chip px-2.5 py-1 text-body font-semibold">{t`Needs you`}</span>
        </div>
        <h2 className="line-clamp-3 wrap-anywhere text-heading2 font-semibold" dir="auto">
          {title}
        </h2>
        {task ? (
          <button
            type="button"
            className="hp-button mt-1 text-heading3"
            data-tone="hero"
            onClick={() => openReview(task)}
          >
            {t`Review`}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function Tile({ screen, bot, browser }: Shown) {
  const { t } = useLingui();
  const { tab, task, state } = screen;
  const title = task?.title || (tab ? browserTabName(tab) : bot.name);
  const progress = task?.progress;
  const status =
    state === "needs_you"
      ? t`Needs you`
      : browser.unread
        ? botBrowserStatus(browser, state === "working")
        : state === "working"
          ? progress
            ? t`${progress}% done`
            : t`Working on it`
          : tab?.site && tab.site !== title
            ? tab.site
            : t`Not working now`;
  return (
    <Link
      to={botComputerPath(bot.id)}
      aria-label={t`Watch ${bot.name}’s screen: ${title}, ${status}`}
      className={`h-card hp-tile hp-screen block h-full min-w-0 p-1.5 ${state === "idle" ? "hp-idle" : ""}`}
    >
      <ScreenPicture browser={browser} tab={tab} live={state !== "idle"} />
      <span className="flex min-w-0 items-center gap-2.5 px-2.5 py-3">
        <Face bot={bot} size={32} />
        <span className="min-w-0">
          <span className="line-clamp-2 wrap-anywhere text-body-lg font-semibold" dir="auto">
            {title}
          </span>
          <span
            className={`block truncate text-body ${state === "needs_you" ? "hp-needs" : state === "idle" ? "" : "h-soft"}`}
            dir="auto"
          >
            {status}
          </span>
        </span>
      </span>
    </Link>
  );
}
