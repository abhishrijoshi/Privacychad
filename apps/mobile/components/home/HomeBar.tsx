import { useLingui } from "@lingui/react/macro";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeTab } from "../../lib/home/home-nav";
import { useHomeNav } from "../../lib/home/home-nav";
import { useHomePalette } from "../../lib/home/use-home-look";
import { NativeSymbol } from "../native/native-symbol";
import { Glass, useGlassEdge } from "./ui";

export const HOME_BAR_HEIGHT = 64;
const HOME_BAR_GAP = 14;
/** The strip for swiping home is thinner than this; the three buttons are taller. */
const SWIPE_STRIP = 34;

/** The bar stands right on the strip for swiping home, and a little above the three buttons. */
function homeBarBottom(insetsBottom: number): number {
  return insetsBottom > SWIPE_STRIP ? insetsBottom + 6 : Math.max(insetsBottom, HOME_BAR_GAP);
}

export function homeBarRoom(insetsBottom: number): number {
  return HOME_BAR_HEIGHT + homeBarBottom(insetsBottom) + 12;
}

const ICONS: Record<HomeTab, Pick<ComponentProps<typeof NativeSymbol>, "ios" | "android">> = {
  today: { ios: "sun.max", android: "sunny-outline" },
  chats: { ios: "bubble.left.and.bubble.right", android: "chatbubbles-outline" },
  screens: { ios: "display", android: "desktop-outline" },
};

/** Today, Chats and Screens, with Add task beside them. Floats over the list. */
export function HomeBar({ needsYou }: { needsYou: number }) {
  const { t } = useLingui();
  const nav = useHomeNav();
  const palette = useHomePalette();
  const edge = useGlassEdge();
  const insets = useSafeAreaInsets();
  const labels: Record<HomeTab, string> = {
    today: t`Today`,
    chats: t`Chats`,
    screens: t`Screens`,
  };
  return (
    <Glass
      surface="bar"
      overPictures={nav.tab === "screens"}
      style={[styles.bar, { bottom: homeBarBottom(insets.bottom) }]}
    >
      <View accessibilityRole="tablist" style={styles.tabs}>
        {(["today", "chats", "screens"] as const).map((tab) => {
          const chosen = nav.tab === tab;
          const count = tab === "today" ? needsYou : 0;
          return (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: chosen }}
              accessibilityLabel={count ? t`${labels[tab]}, ${count} waiting for you` : labels[tab]}
              onPress={() => nav.setTab(tab)}
              style={styles.tab}
            >
              <NativeSymbol {...ICONS[tab]} size={22} color={chosen ? palette.ink : palette.soft} />
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={[styles.label, { color: chosen ? palette.ink : palette.soft }]}
              >
                {labels[tab]}
              </Text>
              {count ? (
                <View style={[styles.count, { backgroundColor: palette.strong }]}>
                  <Text
                    maxFontSizeMultiplier={1}
                    style={[styles.countText, { color: palette.onStrong }]}
                  >
                    {count > 9 ? "9+" : count}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => nav.openAddTask()}
        style={({ pressed }) => [
          styles.add,
          { backgroundColor: palette.strong },
          edge,
          pressed && styles.pressed,
        ]}
      >
        <NativeSymbol ios="plus" android="add" size={22} color={palette.onStrong} />
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.15}
          style={[styles.addLabel, { color: palette.onStrong }]}
        >
          {t`Add task`}
        </Text>
      </Pressable>
    </Glass>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    start: 14,
    end: 14,
    height: HOME_BAR_HEIGHT,
    borderRadius: HOME_BAR_HEIGHT / 2,
    flexDirection: "row",
    alignItems: "center",
    paddingStart: 6,
    paddingEnd: 7,
  },
  tabs: { flex: 1, flexDirection: "row" },
  tab: {
    flex: 1,
    maxWidth: 74,
    height: HOME_BAR_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  label: { fontSize: 13, fontWeight: "500" },
  count: {
    position: "absolute",
    top: 5,
    start: "56%",
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: { fontSize: 11.5, fontWeight: "700" },
  add: {
    height: 50,
    borderRadius: 25,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingStart: 13,
    paddingEnd: 17,
  },
  addLabel: { fontSize: 16, fontWeight: "600" },
  pressed: { opacity: 0.8 },
});
