import type { Bot } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { linkedPlanSearch } from "../lib/billing/plan-selection";
import { applyAccountCapabilities } from "../lib/bootstrap";
import { useQueryUserId, useSpaceQueries } from "../lib/query/query";
import { createSpaceRpc, selectedSpaceId } from "../lib/query/rpc";
import { spaceChanged } from "../lib/query/space-changes";
import { openOrganizationSpace } from "../lib/spaces/organizations";
import { useEventListener } from "../lib/use-event-listener";
import { TimezonePrompt, withSavedTimezone } from "../pages/shell/timezone-prompt";
import { useBrowserNotifications } from "../pages/shell/use-browser-notifications";
import { useReportedUiLocale } from "../pages/shell/use-reported-ui-locale";
import { chatAlertRoute } from "../pages/shell/use-shell-navigation";

const NO_BOTS: Bot[] = [];
/** Switching back and forth between windows does not read everything again each time. */
const FOCUS_REFRESH_MS = 5_000;

/**
 * What the chat shell does for the whole app while a chat is open, for the Today design's other
 * pages: live updates, notifications, the account's Labs, language and time zone, and sending
 * someone who has no agent yet to set one up.
 */
export function HomeLive() {
  const [spaceId] = useState(selectedSpaceId);
  const [rpc] = useState(() => createSpaceRpc(spaceId));
  const navigate = useNavigate();
  const { search } = useLocation();
  const userId = useQueryUserId();
  const queryClient = useQueryClient();
  const queries = useSpaceQueries(spaceId);
  const { data: me } = useQuery(queries.me.queryOptions());
  const { data: bots, isFetchedAfterMount: botsFresh } = useQuery(queries.bots.list.queryOptions());
  const { data: spaces, isFetchedAfterMount: spacesFresh } = useQuery({
    ...queries.spaces.list.queryOptions({ input: {} }),
    enabled: bots?.length === 0,
  });
  const botsRef = useRef<Bot[]>(NO_BOTS);
  botsRef.current = bots ?? NO_BOTS;
  const noChat = useRef<string | undefined>(undefined);

  // The first page of a visit may never load the shell's bootstrap, which is what fills these.
  useEffect(() => {
    if (me) applyAccountCapabilities(me);
  }, [me]);
  useReportedUiLocale(rpc, me?.locale);

  const catchUp = () => {
    void bestEffort(
      "refresh Today",
      Promise.all([
        spaceChanged("runs", queryClient),
        spaceChanged("board", queryClient),
        queryClient.invalidateQueries({ queryKey: queries.bots.list.key() }),
      ]),
    );
  };
  useBrowserNotifications(bots ?? NO_BOTS, botsRef, {
    rpc,
    activeBotId: noChat,
    activeGroupId: noChat,
    notificationSounds: me?.chatPreferences?.notificationSounds,
    meId: userId ?? undefined,
    openChat: (chat) => {
      const path = chatAlertRoute(chat);
      const here = spaceId ?? me?.spaceId;
      if (chat.spaceId && chat.spaceId !== here)
        void bestEffort(
          "open a chat in another Space",
          openOrganizationSpace(userId, chat.spaceId, path),
        );
      else navigate(path);
    },
    // Sent when the stream opens and again after it reconnects, so it is the catch-up too.
    roster: { changed: catchUp },
  });
  const lastFocus = useRef(0);
  const onFocus = () => {
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    if (now - lastFocus.current < FOCUS_REFRESH_MS) return;
    lastFocus.current = now;
    catchUp();
  };
  useEventListener(window, "focus", onFocus);
  useEventListener(document, "visibilitychange", onFocus);

  // The same rule as the shell: only someone's very first agent anywhere goes through onboarding.
  // A list kept from before that agent was made does not count.
  if (
    botsFresh &&
    spacesFresh &&
    bots?.length === 0 &&
    spaces &&
    spaces.firstBotDue !== false &&
    spaces.current.groups.length === 0 &&
    !spaces.spaces.some((space) => space.hasContent)
  )
    return <Navigate to={`/onboarding${linkedPlanSearch(search)}`} replace />;
  if (!userId || !me) return null;
  return (
    <TimezonePrompt
      key={userId}
      userId={userId}
      timezone={me.timezone}
      onSaved={(saved, adopted) =>
        queryClient.setQueryData(queries.me.queryKey(), (current) =>
          withSavedTimezone(current, saved, adopted),
        )
      }
    />
  );
}
