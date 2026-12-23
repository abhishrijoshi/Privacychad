import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { firstDayOfWeek, homeMonthWeeks, homeStepMonth, localDateKey } from "@rakazo/core";
import { useMemo } from "react";
import { I18nManager, Pressable, StyleSheet, Text, View } from "react-native";
import { useGlass, useHomePalette } from "../../../lib/home/use-home-look";
import { useDateLocale } from "../../../lib/i18n/i18n";
import { hapticSelection } from "../../../lib/native/haptics";
import { HomeButton, HomeIconButton, HomeText } from "../ui";

const DAY = 41;

/** One month: a dot under each day that holds something, today outlined, the chosen day filled. */
export function MonthGrid({
  day,
  today,
  count,
  onPick,
}: {
  day: Date;
  today: Date;
  /** How many things a day holds, by its `localDateKey`. */
  count: (key: string) => number;
  onPick: (day: Date) => void;
}) {
  const { t } = useLingui();
  const locale = useDateLocale();
  const palette = useHomePalette();
  const glass = useGlass();
  const weeks = useMemo(() => homeMonthWeeks(day, firstDayOfWeek(locale)), [day, locale]);
  // Every full month has a week with all seven days in it.
  const names = weeks.find((week) => week.every(Boolean)) ?? [];
  const dayKey = localDateKey(day);
  const todayKey = localDateKey(today);
  const before = {
    ios: "chevron.backward",
    android: I18nManager.isRTL ? "chevron-forward" : "chevron-back",
  } as const;
  const after = {
    ios: "chevron.forward",
    android: I18nManager.isRTL ? "chevron-back" : "chevron-forward",
  } as const;
  return (
    <View style={[styles.card, { backgroundColor: glass ? palette.glass.solid : palette.page }]}>
      <View style={styles.bar}>
        <HomeText variant="heading" accessibilityLiveRegion="polite" style={styles.month}>
          {day.toLocaleDateString(locale, { month: "long", year: "numeric" })}
        </HomeText>
        {dayKey === todayKey ? null : (
          <HomeButton label={t`Today`} tone="quiet" size="small" onPress={() => onPick(today)} />
        )}
        <HomeIconButton
          label={t`Previous month`}
          icon={before}
          onPress={() => onPick(homeStepMonth(day, -1, today))}
        />
        <HomeIconButton
          label={t`Next month`}
          icon={after}
          onPress={() => onPick(homeStepMonth(day, 1, today))}
        />
      </View>
      <View
        style={styles.week}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {names.map((date) => (
          <Text
            key={date?.getDay()}
            maxFontSizeMultiplier={1.5}
            style={[styles.weekday, { color: palette.soft }]}
          >
            {date?.toLocaleDateString(locale, { weekday: "narrow" })}
          </Text>
        ))}
      </View>
      {weeks.map((week, index) => (
        <View key={week.find(Boolean)?.getDate()} style={styles.week}>
          {week.map((date, column) => {
            if (!date)
              return <View key={`${index}-${names[column]?.getDay()}`} style={styles.cell} />;
            const key = localDateKey(date);
            const chosen = key === dayKey;
            const things = count(key);
            const full = date.toLocaleDateString(locale, { dateStyle: "full" });
            const held = things
              ? plural(things, { one: "# thing", other: "# things" })
              : t`Nothing planned`;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={
                  key === todayKey ? t`Today, ${full}, ${held}` : `${full}, ${held}`
                }
                accessibilityState={{ selected: chosen }}
                onPress={() => {
                  hapticSelection();
                  onPick(date);
                }}
                style={({ pressed }) => [styles.cell, pressed && styles.pressed]}
              >
                <View
                  style={[
                    styles.day,
                    key === todayKey && { borderWidth: 1.5, borderColor: palette.soft },
                    chosen && { backgroundColor: palette.strong, borderColor: palette.strong },
                  ]}
                >
                  <Text
                    maxFontSizeMultiplier={1.5}
                    style={[styles.number, { color: chosen ? palette.onStrong : palette.ink }]}
                  >
                    {date.toLocaleDateString(locale, { day: "numeric" })}
                  </Text>
                  {things ? (
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: chosen ? palette.onStrong : palette.soft },
                      ]}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 26, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 12, gap: 2 },
  bar: { flexDirection: "row", alignItems: "center", gap: 2, paddingStart: 10 },
  month: { flex: 1 },
  week: { flexDirection: "row" },
  weekday: { flex: 1, textAlign: "center", fontSize: 13.5, fontWeight: "500", paddingVertical: 5 },
  cell: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center" },
  day: {
    width: DAY,
    height: DAY,
    borderRadius: DAY / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  number: { fontSize: 16.5, fontWeight: "500" },
  dot: { position: "absolute", bottom: 4, width: 4, height: 4, borderRadius: 2 },
  pressed: { opacity: 0.6 },
});
