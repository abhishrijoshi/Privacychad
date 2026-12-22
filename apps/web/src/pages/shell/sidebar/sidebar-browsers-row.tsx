import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { allBrowsersSummary } from "@rakazo/i18n/browser-tabs";
import { BotAvatar } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Globe } from "lucide-react";
import { IconTooltip } from "../../../components/IconTooltip";
import type { SpaceQueries } from "../../../lib/query/query";

const AVATARS_SHOWN = 4;

/** Above the chats: how many browser tabs the bots have open, and the way to see them all. */
export function SidebarBrowsersRow({
  queries,
  bots,
  mini = false,
  onOpen,
}: {
  queries: SpaceQueries;
  bots: readonly Bot[];
  mini?: boolean;
  onOpen: () => void;
}) {
  const { t } = useLingui();
  const { data: browsers } = useQuery({
    ...queries.computer.browsers.queryOptions(),
    enabled: bots.length > 0,
    refetchOnWindowFocus: true,
  });
  // No bot here has a browser of its own, such as when they all work on someone's own machine.
  if (bots.length === 0 || browsers?.length === 0) return null;
  if (mini)
    return (
      <IconTooltip label={t`All browsers`} side="inline-end">
        <button
          type="button"
          onClick={onOpen}
          aria-label={t`All browsers`}
          data-testid="sidebar-all-browsers"
          className="mx-auto mb-1 flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
        >
          <Globe size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </IconTooltip>
    );
  const byId = new Map(bots.map((bot) => [bot.id, bot]));
  const shown = (browsers ?? [])
    .filter((browser) => browser.open && browser.tabs.length > 0)
    .flatMap((browser) => byId.get(browser.botId) ?? [])
    .slice(0, AVATARS_SHOWN);
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="sidebar-all-browsers"
      className="mb-2 flex w-full min-w-0 shrink-0 items-center gap-2.5 rounded-xl border border-sidebar-border px-2.5 py-2 text-start transition-colors hover:bg-sidebar-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
    >
      <Globe
        size={18}
        strokeWidth={1.75}
        aria-hidden="true"
        className="shrink-0 text-muted-foreground"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-sidebar-foreground">
          <Trans>All browsers</Trans>
        </span>
        <span className="block min-h-4 truncate text-label text-muted-foreground">
          {browsers ? allBrowsersSummary(browsers) : null}
        </span>
      </span>
      <span aria-hidden="true" className="isolate flex shrink-0 -space-x-1 rtl:space-x-reverse">
        {shown.map((bot) => (
          <span key={bot.id} className="rounded-full bg-sidebar ring-2 ring-sidebar">
            <BotAvatar
              avatarSet={bot.avatarSet}
              color={bot.color}
              identity={bot.id}
              size={20}
              activity="idle"
            />
          </span>
        ))}
      </span>
      <ChevronRight
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        className="shrink-0 text-muted-foreground rtl:rotate-180"
      />
    </button>
  );
}
