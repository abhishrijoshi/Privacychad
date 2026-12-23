import type { HomeTask } from "@rakazo/core";
import { accountDisplay } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeNav, HomeSheetState } from "../../../lib/home/home-nav";
import { HomeNavContext } from "../../../lib/home/home-nav";
import { useHomeDataWhile } from "../../../lib/home/use-home-data";
import { useSplitView } from "../../../lib/layout/split-view";
import { queryClient, rpcQuery } from "../../../lib/query/query";
import { AddTaskSheet } from "../add/AddTaskSheet";
import { CalendarSheet } from "../calendar/CalendarSheet";
import { HomeBackdrop } from "../ui";
import { HomeRail } from "./HomeRail";
import type { HomeRequest } from "./home-request";
import { requestHome } from "./home-request";

/**
 * The rail while a chat or another screen covers the shell that owns it. Add task and Calendar
 * open right here, so the chat stays open under them; a tab goes back to the shell.
 */
export function RailBesideChat({ onSheet }: { onSheet: (open: boolean) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { split, railWidth } = useSplitView();
  const [sheet, setSheet] = useState<HomeSheetState>(null);
  const data = useHomeDataWhile(true);
  const me = useQuery(rpcQuery("me"), queryClient).data;
  const initial = accountDisplay(me ?? {}, "").initial ?? "";
  const open = sheet !== null;
  useEffect(() => {
    onSheet(open);
    return () => onSheet(false);
  }, [onSheet, open]);
  const nav = useMemo<HomeNav>(() => {
    const goHome = (request: HomeRequest) => {
      setSheet(null);
      requestHome(request);
      router.dismissTo("/");
    };
    return {
      tab: "chats",
      setTab: (tab) => goHome({ tab }),
      sheet,
      openAddTask: (text) => setSheet({ kind: "add", ...(text ? { text } : {}) }),
      openReview: (review: HomeTask) => goHome({ tab: "today", review }),
      openCalendar: () => setSheet({ kind: "calendar" }),
      openBoard: () => router.push("/board"),
      closeSheet: () => setSheet(null),
      openSettings: () => router.push("/account"),
      openSearch: () => router.push("/search"),
      openChat: ({ botId, botName, groupId }) => {
        setSheet(null);
        if (groupId) router.push({ pathname: "/group-thread", params: { groupId } });
        else if (botId)
          router.push({
            pathname: "/thread",
            params: { botId, ...(botName && { name: botName }) },
          });
      },
      wide: split,
      bottomRoom: insets.bottom + 24,
    };
  }, [sheet, router, split, insets.bottom]);
  return (
    <HomeNavContext value={nav}>
      {split ? (
        <View
          style={[styles.rail, { width: railWidth }]}
          accessibilityElementsHidden={open}
          importantForAccessibility={open ? "no-hide-descendants" : "auto"}
        >
          {/* The same page and lights as the shell, so the rail does not change between them. */}
          <View pointerEvents="none" style={[styles.page, { width }]}>
            <HomeBackdrop>{null}</HomeBackdrop>
          </View>
          <HomeRail
            place={pathname === "/browsers" ? "browsers" : "chats"}
            needsYou={data.tasks.needsYou.length}
            initial={initial}
          />
        </View>
      ) : null}
      {sheet ? (
        <View style={styles.over}>
          {sheet.kind === "add" ? (
            <AddTaskSheet data={data} text={sheet.text} onClose={nav.closeSheet} />
          ) : (
            <CalendarSheet data={data} onClose={nav.closeSheet} />
          )}
        </View>
      ) : null}
    </HomeNavContext>
  );
}

const styles = StyleSheet.create({
  rail: { overflow: "hidden" },
  page: { position: "absolute", top: 0, bottom: 0, start: 0 },
  over: { position: "absolute", top: 0, bottom: 0, start: 0, end: 0, zIndex: 1 },
});
