import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import type { HomeCalendarItem } from "@rakazo/core";
import { localDateKey } from "@rakazo/core";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { errorText } from "../../../lib/api/user-error";
import { useHomeNav } from "../../../lib/home/home-nav";
import type { HomeData } from "../../../lib/home/use-home-data";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { useDateLocale } from "../../../lib/i18n/i18n";
import { useInboxDay } from "../../../lib/inbox/use-inbox-day";
import { BotAvatar } from "../../bots/bot-avatar";
import { NativeSymbol } from "../../native/native-symbol";
import { HomeButton, HomeIconButton, HomeText } from "../ui";
import { MonthGrid } from "./MonthGrid";
import { useHomeCalendar } from "./use-home-calendar";
import { useOpenEntry } from "./use-open-entry";

/** A month and the chosen day's list. It brings no frame of its own, so a side panel can hold it. */
export function CalendarContent({ data, onClose }: { data: HomeData; onClose: () => void }) {
  const { t } = useLingui();
  const locale = useDateLocale();
  const palette = useHomePalette();
  const router = useRouter();
  const nav = useHomeNav();
  const midnight = useInboxDay();
  const today = useMemo(() => new Date(midnight), [midnight]);
  // Null follows today, so a sheet left open overnight moves on with it.
  const [picked, setPicked] = useState<Date | null>(null);
  const day = picked ?? today;
  const todayKey = localDateKey(today);
  const isToday = localDateKey(day) === todayKey;
  const calendar = useHomeCalendar({ data, day, today });
  const items = calendar.items.get(localDateKey(day)) ?? [];
  const bots = new Map(data.bots.map((bot) => [bot.id, bot]));

  function openChat(botId: string, groupId: string | null = null) {
    onClose();
    nav.openChat({ botId, botName: bots.get(botId)?.name ?? null, groupId });
  }
  const openEntry = useOpenEntry({ openChat, onLeave: onClose });

  function timeText({ time }: HomeCalendarItem): string {
    if (!time) return "";
    if (time.type === "all_day") return t`All day`;
    const hour = new Date(time.at).toLocaleTimeString(locale, {
      hour: "numeric",
      minute: "2-digit",
    });
    return time.type === "until" ? t`Until ${hour}` : hour;
  }

  function open(item: HomeCalendarItem): (() => void) | undefined {
    const { entry, task, botId } = item;
    if (entry) return () => openEntry(entry, timeText(item));
    if (item.kind === "needs_you" && task) return () => nav.openReview(task);
    if (botId) return () => openChat(botId, task?.groupId);
    return undefined;
  }

  const headline = items.length
    ? isToday
      ? plural(items.length, { one: "# thing today", other: "# things today" })
      : plural(items.length, { one: "# thing that day", other: "# things that day" })
    : calendar.loading
      ? t`Loading`
      : calendar.error
        ? t`Could not load calendar`
        : t`Nothing planned`;

  return (
    <View style={styles.content}>
      <View style={styles.head}>
        <View style={styles.words}>
          <HomeText variant="section" color={palette.soft}>
            {day.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}
          </HomeText>
          <HomeText variant="title" accessibilityRole="header" accessibilityLiveRegion="polite">
            {headline}
          </HomeText>
        </View>
        <HomeIconButton
          label={t`Close`}
          icon={{ ios: "xmark", android: "close" }}
          filled
          onPress={onClose}
        />
      </View>
      <MonthGrid
        day={day}
        today={today}
        count={(key) => calendar.items.get(key)?.length ?? 0}
        onPick={(date) => setPicked(localDateKey(date) === todayKey ? null : date)}
      />
      <View>
        {items.map((item) => (
          <DayRow
            key={item.key}
            item={item}
            bot={item.botId ? bots.get(item.botId) : undefined}
            time={timeText(item)}
            onPress={open(item)}
          />
        ))}
      </View>
      {calendar.loading ? <ActivityIndicator color={palette.soft} style={styles.wait} /> : null}
      {calendar.error ? (
        <View style={styles.trouble}>
          <HomeText variant="small" color={palette.soft} accessibilityRole="alert">
            {errorText(calendar.error, t`Could not load calendar.`)}
          </HomeText>
          <HomeButton label={t`Try again`} tone="quiet" size="small" onPress={calendar.retry} />
        </View>
      ) : null}
      {calendar.turnOn ? (
        <HomeButton
          label={t`Turn on calendar`}
          tone="quiet"
          busy={calendar.turnOn.pending}
          onPress={calendar.turnOn.run}
        />
      ) : calendar.on ? (
        <HomeButton
          label={t`Open full calendar`}
          tone="quiet"
          onPress={() => {
            onClose();
            router.push("/calendar");
          }}
        />
      ) : null}
    </View>
  );
}

function DayRow({
  item,
  bot,
  time,
  onPress,
}: {
  item: HomeCalendarItem;
  bot: Bot | undefined;
  time: string;
  onPress: (() => void) | undefined;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const done = item.kind === "done";
  const name = bot?.name;
  const progress = item.task?.progress;
  const title = item.title || name || t`Task`;
  const meeting = item.entry?.source === "meeting" || item.entry?.source === "meeting_booking";
  const detail = {
    needs_you: t`Needs you`,
    working: progress ? t`${progress}% done` : t`Working on it`,
    task: name ? t`Routine, ${name}` : t`Routine`,
    calendar: item.entry?.notes ?? (meeting ? t`Meeting` : t`From your calendar`),
    done: t`Done`,
  }[item.kind];
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[title, detail, time].filter(Boolean).join(", ")}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.face, done && styles.faded]}>
        {bot ? (
          <BotAvatar identity={bot.id} color={bot.color} avatarSet={bot.avatarSet} size={34} />
        ) : done ? (
          <NativeSymbol ios="checkmark" android="checkmark" size={22} color={palette.done} />
        ) : meeting ? (
          <NativeSymbol ios="video" android="videocam-outline" size={24} color={palette.soft} />
        ) : (
          <NativeSymbol ios="calendar" android="calendar-outline" size={24} color={palette.soft} />
        )}
      </View>
      <View style={styles.words}>
        <HomeText numberOfLines={2} color={done ? palette.done : palette.ink}>
          {title}
        </HomeText>
        <HomeText
          variant="small"
          numberOfLines={1}
          color={done ? palette.done : item.kind === "needs_you" ? palette.warn : palette.soft}
        >
          {detail}
        </HomeText>
      </View>
      {time ? (
        <HomeText variant="small" color={done ? palette.done : palette.soft} style={styles.time}>
          {time}
        </HomeText>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, width: "100%", maxWidth: 560, alignSelf: "center" },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 6 },
  words: { flex: 1, minWidth: 0 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 56,
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  face: { width: 36, alignItems: "center" },
  faded: { opacity: 0.55 },
  time: { flexShrink: 0, maxWidth: "40%", fontVariant: ["tabular-nums"] },
  wait: { paddingVertical: 12 },
  trouble: { alignItems: "flex-start", gap: 10, paddingHorizontal: 6 },
  pressed: { opacity: 0.6 },
});
