import { useLingui } from "@lingui/react/macro";
import { mixColor } from "@rakazo/ui-tokens/themes";
import { useRouter } from "expo-router";
import type { ComponentProps } from "react";
import { I18nManager, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeTab } from "../../../lib/home/home-nav";
import { useHomeNav } from "../../../lib/home/home-nav";
import { useGlass, useHomePalette } from "../../../lib/home/use-home-look";
import { useSplitView } from "../../../lib/layout/split-view";
import { NativeSymbol } from "../../native/native-symbol";
import { useGlassEdge } from "../ui";

type Symbol = Pick<ComponentProps<typeof NativeSymbol>, "ios" | "android">;
type RailPlace = HomeTab | "browsers";

const ITEM_WIDTH = 78;
const EDGE = 4;

/** The Today design's bar on a wide window: it stays on the start side of every tab and chat. */
export function HomeRail({
  place,
  needsYou,
  initial,
}: {
  place: RailPlace;
  needsYou: number;
  initial: string;
}) {
  const { t } = useLingui();
  const nav = useHomeNav();
  const router = useRouter();
  const palette = useHomePalette();
  const glass = useGlass();
  const edge = useGlassEdge();
  const insets = useSafeAreaInsets();
  const { railWidth } = useSplitView();
  // The rail covers a cutout on its side; its buttons stay clear of it.
  const cutout = I18nManager.isRTL ? insets.right : insets.left;
  const itemWidth = Math.min(ITEM_WIDTH, railWidth - cutout - EDGE * 2);
  const today = t`Today`;
  return (
    <View
      style={[
        styles.rail,
        { width: railWidth, borderColor: glass ? palette.glass.edge : palette.line },
      ]}
    >
      {/* Nothing passes under the rail, so its glass is a tint with no blur, thin on black. */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: glass ? palette.glass.bar : mixColor(palette.page, palette.quiet, 0.5),
            opacity: glass && palette.dark ? 0.55 : 1,
          },
        ]}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.items,
          {
            paddingTop: insets.top + 12,
            paddingBottom: insets.bottom + 16,
            paddingStart: cutout,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Add task`}
          onPress={() => nav.openAddTask()}
          style={({ pressed }) => [
            styles.add,
            { width: itemWidth, backgroundColor: palette.strong },
            edge,
            pressed && styles.pressed,
          ]}
        >
          <NativeSymbol ios="plus" android="add" size={25} color={palette.onStrong} />
          <RailLabel text={t`Add task`} color={palette.onStrong} strong />
        </Pressable>
        <RailItem
          width={itemWidth}
          icon={{ ios: "sun.max", android: "sunny-outline" }}
          label={today}
          spoken={needsYou ? t`${today}, ${needsYou} waiting for you` : today}
          count={needsYou}
          chosen={place === "today"}
          onPress={() => nav.setTab("today")}
        />
        <RailItem
          width={itemWidth}
          icon={{ ios: "bubble.left.and.bubble.right", android: "chatbubbles-outline" }}
          label={t`Chats`}
          chosen={place === "chats"}
          onPress={() => nav.setTab("chats")}
        />
        <RailItem
          width={itemWidth}
          icon={{ ios: "display", android: "desktop-outline" }}
          label={t`Screens`}
          chosen={place === "screens"}
          onPress={() => nav.setTab("screens")}
        />
        <RailItem
          width={itemWidth}
          icon={{ ios: "calendar", android: "calendar-outline" }}
          label={t`Calendar`}
          onPress={nav.openCalendar}
        />
        <RailItem
          width={itemWidth}
          icon={{ ios: "globe", android: "globe-outline" }}
          label={t`All browsers`}
          chosen={place === "browsers"}
          onPress={() => {
            if (place !== "browsers") router.push("/browsers");
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Settings`}
          onPress={nav.openSettings}
          style={({ pressed }) => [
            styles.letter,
            { backgroundColor: glass ? palette.glass.solid : palette.card },
            pressed && styles.pressed,
          ]}
        >
          <Text maxFontSizeMultiplier={1.3} style={[styles.letterText, { color: palette.ink }]}>
            {initial}
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

/** `chosen` is left out for what opens over the page instead of being a place. */
function RailItem({
  width,
  icon,
  label,
  spoken = label,
  count = 0,
  chosen,
  onPress,
}: {
  width: number;
  icon: Symbol;
  label: string;
  spoken?: string;
  count?: number;
  chosen?: boolean;
  onPress: () => void;
}) {
  const palette = useHomePalette();
  const glass = useGlass();
  const color = chosen ? palette.ink : palette.soft;
  const chosenFill = palette.dark ? (glass ? palette.glass.quiet : palette.quiet) : palette.card;
  return (
    <Pressable
      accessibilityRole={chosen === undefined ? "button" : "tab"}
      accessibilityLabel={spoken}
      accessibilityState={chosen === undefined ? undefined : { selected: chosen }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.item,
        { width },
        chosen && { backgroundColor: chosenFill },
        pressed && styles.pressed,
      ]}
    >
      <View>
        <NativeSymbol {...icon} size={24} color={color} />
        {count ? (
          <View style={[styles.count, { backgroundColor: palette.strong }]}>
            <Text maxFontSizeMultiplier={1} style={[styles.countText, { color: palette.onStrong }]}>
              {count > 9 ? "9+" : count}
            </Text>
          </View>
        ) : null}
      </View>
      <RailLabel text={label} color={color} />
    </Pressable>
  );
}

/** Two lines and a little shrinking keep long words whole in the narrow rail. */
function RailLabel({ text, color, strong }: { text: string; color: string; strong?: boolean }) {
  return (
    <Text
      numberOfLines={2}
      adjustsFontSizeToFit
      minimumFontScale={0.75}
      maxFontSizeMultiplier={1.3}
      style={[styles.label, strong && styles.labelStrong, { color }]}
    >
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  rail: { height: "100%", borderEndWidth: StyleSheet.hairlineWidth },
  scroll: { flex: 1 },
  items: { flexGrow: 1, alignItems: "center", gap: 7 },
  letter: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginTop: "auto",
  },
  letterText: { fontSize: 17, fontWeight: "600" },
  add: {
    minHeight: 76,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 8,
    marginBottom: 9,
  },
  item: {
    minHeight: 64,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 7,
  },
  label: { fontSize: 13.5, lineHeight: 17, fontWeight: "500", textAlign: "center" },
  labelStrong: { fontWeight: "600" },
  count: {
    position: "absolute",
    top: -6,
    start: 15,
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: { fontSize: 11.5, fontWeight: "700" },
  pressed: { opacity: 0.75 },
});
