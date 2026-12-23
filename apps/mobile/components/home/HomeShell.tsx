import type { HomeTask } from "@rakazo/core";
import { accountDisplay } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useCallback, useMemo, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeNav, HomeSheetState, HomeTab } from "../../lib/home/home-nav";
import { HomeNavContext } from "../../lib/home/home-nav";
import { useHomeData } from "../../lib/home/use-home-data";
import { useTodayColumns } from "../../lib/home/use-today-columns";
import { queryClient, rpcQuery } from "../../lib/query/query";
import { AddTaskSheet } from "./add/AddTaskSheet";
import { CalendarSheet } from "./calendar/CalendarSheet";
import { HomeBar, homeBarRoom } from "./HomeBar";
import { ReviewSheet } from "./review/ReviewSheet";
import { ScreensTab } from "./screens/ScreensTab";
import { TodayTab } from "./today/TodayTab";
import { HomeBackdrop } from "./ui";
import { WideHome } from "./wide/WideHome";

/**
 * The Today design: three tabs, a floating bar and one sheet at a time. `chats` is the chat list
 * the app already had; it stays mounted so its badge, prompts and saved chats keep working.
 */
export function HomeShell({ chats, wide = false }: { chats: ReactNode; wide?: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<HomeTab>("today");
  const [sheet, setSheet] = useState<HomeSheetState>(null);
  const data = useHomeData();
  const reviewBeside = useTodayColumns().review && tab === "today";
  const me = useQuery(rpcQuery("me"), queryClient).data;
  const closeSheet = useCallback(() => setSheet(null), []);
  const nav = useMemo<HomeNav>(
    () => ({
      tab,
      // Beside the list, Review stays open while the person looks at another tab.
      setTab: (next) => {
        setTab(next);
        setSheet(null);
      },
      sheet,
      openAddTask: (text) => setSheet({ kind: "add", ...(text ? { text } : {}) }),
      openReview: (task: HomeTask) => setSheet({ kind: "review", task }),
      openCalendar: () => setSheet({ kind: "calendar" }),
      closeSheet,
      openSettings: () => router.push("/account"),
      openSearch: () => router.push("/search"),
      openChat: ({ botId, botName, groupId }) => {
        if (groupId) router.push({ pathname: "/group-thread", params: { groupId } });
        else if (botId)
          router.push({
            pathname: "/thread",
            params: { botId, ...(botName && { name: botName }) },
          });
      },
      openBoard: () => router.push("/board"),
      wide,
      bottomRoom: wide ? insets.bottom + 24 : homeBarRoom(insets.bottom),
    }),
    [tab, sheet, closeSheet, router, wide, insets.bottom],
  );
  const initial = accountDisplay(me ?? {}, "").initial ?? "";
  const shown = {
    today: <TodayTab data={data} initial={initial} />,
    chats,
    screens: <ScreensTab data={data} initial={initial} />,
  };
  const over =
    sheet?.kind === "add" ? (
      <AddTaskSheet data={data} text={sheet.text} onClose={closeSheet} />
    ) : sheet?.kind === "review" && !reviewBeside ? (
      <ReviewSheet task={sheet.task} data={data} onClose={closeSheet} />
    ) : sheet?.kind === "calendar" ? (
      <CalendarSheet data={data} onClose={closeSheet} />
    ) : null;
  return (
    <HomeNavContext value={nav}>
      <HomeBackdrop
        over={
          <>
            {wide || sheet ? null : <HomeBar needsYou={data.tasks.needsYou.length} />}
            {over}
          </>
        }
      >
        <WideHome data={data} initial={initial} tabs={shown} />
      </HomeBackdrop>
    </HomeNavContext>
  );
}
