import type { HomeTask } from "@rakazo/core";
import { accountDisplay } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeNav, HomeSheetState, HomeTab } from "../../lib/home/home-nav";
import { HomeNavContext } from "../../lib/home/home-nav";
import { useHomeData } from "../../lib/home/use-home-data";
import { rpcQuery } from "../../lib/query/query";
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
  const me = useQuery(rpcQuery("me")).data;
  const closeSheet = useCallback(() => setSheet(null), []);
  const nav = useMemo<HomeNav>(
    () => ({
      tab,
      setTab,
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
    ) : sheet?.kind === "review" && !wide ? (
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
        {wide ? (
          <WideHome data={data} initial={initial} tabs={shown} />
        ) : (
          (["today", "chats", "screens"] as const).map((name) =>
            name === tab || name === "chats" ? (
              <View
                key={name}
                style={name === tab ? styles.shown : styles.hidden}
                accessibilityElementsHidden={name !== tab || sheet !== null}
                importantForAccessibility={
                  name !== tab || sheet !== null ? "no-hide-descendants" : "auto"
                }
              >
                {shown[name]}
              </View>
            ) : null,
          )
        )}
      </HomeBackdrop>
    </HomeNavContext>
  );
}

const styles = StyleSheet.create({ shown: { flex: 1 }, hidden: { display: "none" } });
