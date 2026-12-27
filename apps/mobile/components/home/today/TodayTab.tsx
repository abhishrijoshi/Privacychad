import { useLingui } from "@lingui/react/macro";
import type { ReactElement } from "react";
import { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorText } from "../../../lib/api/user-error";
import { useHomeNav } from "../../../lib/home/home-nav";
import { useHomeNews } from "../../../lib/home/news-lines";
import type { HomeData } from "../../../lib/home/use-home-data";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { useDateLocale } from "../../../lib/i18n/i18n";
import { useInboxDay } from "../../../lib/inbox/use-inbox-day";
import { NativeSymbol } from "../../native/native-symbol";
import { HomeAllowAllStrips } from "../approvals/HomeAllowAll";
import {
  HOME_CARD_INSET,
  HOME_GUTTER,
  HomeButton,
  HomeCard,
  HomeIconButton,
  HomeText,
  HomeTopBar,
} from "../ui";
import { SignInNotice } from "./SignInNotice";
import { TodayNews } from "./TodayNews";
import { AskTask, HeroTask, TaskLine } from "./TodayTasks";
import type { TodayRow, TodaySection } from "./today-rows";
import { todayRows } from "./today-rows";
import { todayHeadline } from "./today-words";

/** The day at a glance: what needs the person first, then what the agents do and did. */
export function TodayTab({ data, initial }: { data: HomeData; initial: string }) {
  const { t } = useLingui();
  const nav = useHomeNav();
  const insets = useSafeAreaInsets();
  const palette = useHomePalette();
  const news = useHomeNews();
  const [allDone, setAllDone] = useState(false);
  // Background reads run often while something works; only a pull shows the spinner.
  const [pulled, setPulled] = useState(false);
  const { tasks, bots, loading, error } = data;
  const rows = useMemo(() => todayRows(tasks, allDone), [tasks, allDone]);
  const botsById = useMemo(() => new Map(bots.map((bot) => [bot.id, bot])), [bots]);
  const refresh = () => {
    setPulled(true);
    void Promise.all([data.refresh(), news.on && news.place ? news.refresh() : null]).finally(() =>
      setPulled(false),
    );
  };
  const sections: Record<TodaySection, string> = {
    working: t`Working on it`,
    waiting: t`Up next`,
    done: t`Done`,
  };
  const unknown = !rows.length && (loading || Boolean(error));

  const draw = (row: TodayRow): ReactElement => {
    switch (row.kind) {
      case "section":
        return (
          <HomeText
            variant="section"
            accessibilityRole="header"
            style={[styles.section, { marginTop: row.section === "done" ? 12 : 8 }]}
          >
            {sections[row.section]}
          </HomeText>
        );
      case "show_all":
        return (
          <HomeButton
            label={t`Show all`}
            tone="quiet"
            size="small"
            style={styles.showAll}
            onPress={() => setAllDone(true)}
          />
        );
      default: {
        const bot = row.task.botId ? botsById.get(row.task.botId) : undefined;
        const Task = { hero: HeroTask, ask: AskTask, task: TaskLine }[row.kind];
        return <Task task={row.task} bot={bot} />;
      }
    }
  };

  return (
    <View style={styles.fill}>
      {/* A wide window has Settings in its rail. */}
      {nav.wide ? (
        <View style={{ height: insets.top + 10 }} />
      ) : (
        <HomeTopBar initial={initial} onSettings={nav.openSettings}>
          <HomeIconButton
            label={t`Search`}
            icon={{ ios: "magnifyingglass", android: "search-outline" }}
            onPress={nav.openSearch}
          />
        </HomeTopBar>
      )}
      <FlatList
        style={styles.fill}
        contentContainerStyle={{ paddingBottom: nav.bottomRoom }}
        data={rows}
        extraData={botsById}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => draw(item)}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={pulled}
            onRefresh={refresh}
            colors={[palette.ink]}
            progressBackgroundColor={palette.card}
            tintColor={palette.soft}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <DateLine />
            <HomeText variant="title" accessibilityRole="header" style={styles.headline}>
              {unknown ? t`Today` : todayHeadline(tasks.needsYou.length)}
            </HomeText>
            <SignInNotice />
            <TodayNews news={news} />
            <HomeAllowAllStrips />
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <Loading />
          ) : error ? (
            <Notice
              text={errorText(error, t`Could not load your tasks.`)}
              button={t`Try again`}
              onPress={refresh}
              busy={pulled}
            />
          ) : (
            <Notice
              text={t`Your tasks show here while your agents work on them.`}
              button={t`Add task`}
              onPress={() => nav.openAddTask()}
            />
          )
        }
      />
    </View>
  );
}

/** Today's date, which opens the month. */
function DateLine() {
  const { t } = useLingui();
  const nav = useHomeNav();
  const palette = useHomePalette();
  const locale = useDateLocale();
  const day = useInboxDay();
  const open = nav.sheet?.kind === "calendar";
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(
        day,
      ),
    [locale, day],
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={date}
      accessibilityHint={t`Opens the calendar`}
      accessibilityState={{ expanded: open }}
      hitSlop={{ top: 8, bottom: 4 }}
      onPress={open ? nav.closeSheet : nav.openCalendar}
      style={({ pressed }) => [styles.date, pressed && styles.pressed]}
    >
      <HomeText color={palette.soft} style={styles.dateText}>
        {date}
      </HomeText>
      <NativeSymbol
        ios={open ? "chevron.up" : "chevron.down"}
        android={open ? "chevron-up" : "chevron-down"}
        size={16}
        color={palette.soft}
      />
    </Pressable>
  );
}

/** The one thing to do when there is no list to show. */
function Notice({
  text,
  button,
  onPress,
  busy,
}: {
  text: string;
  button: string;
  onPress: () => void;
  busy?: boolean;
}) {
  const palette = useHomePalette();
  return (
    <HomeCard style={styles.notice}>
      <HomeText color={palette.soft}>{text}</HomeText>
      <HomeButton label={button} busy={busy} onPress={onPress} />
    </HomeCard>
  );
}

/** Where the list will be. It holds still, so it needs no reduced motion version. */
function Loading() {
  const { t } = useLingui();
  const palette = useHomePalette();
  const fill = { backgroundColor: palette.quiet };
  return (
    <View accessible accessibilityLabel={t`Loading`} accessibilityState={{ busy: true }}>
      <View style={[styles.loadingCard, fill]} />
      {["70%", "52%", "61%"].map((width) => (
        <View key={width} style={styles.loadingLine}>
          <View style={[styles.loadingFace, fill]} />
          <View style={styles.loadingText}>
            <View style={[styles.loadingBar, fill, { width: width as `${number}%` }]} />
            <View style={[styles.loadingBar, fill, { width: "32%" }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  date: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    minHeight: 32,
    marginTop: 2,
    marginHorizontal: HOME_GUTTER,
  },
  dateText: { flexShrink: 1, fontSize: 15.5, lineHeight: 21 },
  header: { paddingBottom: 9 },
  headline: { paddingHorizontal: HOME_GUTTER },
  section: { paddingHorizontal: HOME_GUTTER, paddingBottom: 3 },
  showAll: { alignSelf: "flex-start", marginStart: HOME_GUTTER, marginTop: 6 },
  notice: { gap: 14, padding: 18 },
  loadingCard: {
    height: 150,
    borderRadius: 26,
    marginHorizontal: HOME_CARD_INSET,
    marginBottom: 14,
  },
  loadingLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    paddingVertical: 9,
    paddingHorizontal: HOME_GUTTER,
  },
  loadingFace: { width: 36, height: 36, borderRadius: 18 },
  loadingText: { flex: 1, gap: 7 },
  loadingBar: { height: 12, borderRadius: 6 },
  pressed: { opacity: 0.72 },
});
