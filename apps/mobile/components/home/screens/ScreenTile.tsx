import { useLingui } from "@lingui/react/macro";
import type { HomeScreen } from "@rakazo/core";
import { homeScreenStatus, homeScreenTitle } from "@rakazo/core";
import { botBrowserStatus } from "@rakazo/i18n/browser-tabs";
import { useState } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { Pressable, StyleSheet, View } from "react-native";
import type { AgentBrowser } from "../../../lib/computers/all-browsers";
import { useHomeNav } from "../../../lib/home/home-nav";
import { useGlass, useHomePalette } from "../../../lib/home/use-home-look";
import { BotAvatar } from "../../bots/bot-avatar";
import { HOME_CARD_INSET, HomeButton, HomeCard, HomeText } from "../ui";
import { ScreenPicture } from "./ScreenPicture";

type ScreenProps = {
  agent: AgentBrowser;
  screen: HomeScreen;
  /** The tab is in view and the app is open, so pictures may be read. */
  visible: boolean;
  onOpen: () => void;
};

function useScreenWords({ agent, screen }: Pick<ScreenProps, "agent" | "screen">) {
  const { t } = useLingui();
  const status = homeScreenStatus(screen);
  if (status.kind === "needs_you") return t`Needs you`;
  if (status.kind === "progress") {
    const { percent } = status;
    return t`${percent}% done`;
  }
  if (status.kind === "working") return t`Working on it`;
  if (status.kind === "site") return status.site;
  return agent.browser.unread ? botBrowserStatus(agent.browser, false) : t`Asleep`;
}

function useScreenLabel(screen: HomeScreen, words: string, live: boolean) {
  const { t } = useLingui();
  const { botName } = screen;
  const title = homeScreenTitle(screen);
  return [title === botName ? botName : `${botName}, ${title}`, words, live ? t`Live` : ""]
    .filter(Boolean)
    .join(", ");
}

/** The screen of the first task that waits for the person, large, with the way to answer it. */
export function HeroScreen({
  agent,
  screen,
  visible,
  onOpen,
  beside,
}: ScreenProps & {
  /** Room for the words next to the picture, so a tablet still shows the other screens. */
  beside: boolean;
}) {
  const { t } = useLingui();
  const nav = useHomeNav();
  const palette = useHomePalette();
  const glass = useGlass();
  const words = useScreenWords({ agent, screen });
  const label = useScreenLabel(screen, words, false);
  const { task } = screen;
  return (
    <View
      style={[
        styles.hero,
        beside && styles.heroBeside,
        { backgroundColor: palette.hero, borderColor: glass ? palette.glass.edge : palette.hero },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t`Opens this screen`}
        onPress={onOpen}
        style={({ pressed }) => [beside && styles.heroPicture, pressed && styles.pressed]}
      >
        <ScreenPicture
          agent={agent}
          screen={screen}
          visible={visible}
          aspectRatio={beside ? 1.6 : 1.87}
          radius={20}
        />
      </Pressable>
      <View style={beside ? styles.heroColumn : styles.heroRow}>
        {/* The picture above already says these words to a screen reader. */}
        <View
          style={beside ? styles.heroStack : styles.heroWords}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Face agent={agent} size={beside ? 44 : 36} />
          <View style={beside ? styles.stackWords : styles.words}>
            <HomeText
              variant={beside ? "ask" : "heading"}
              color={palette.heroInk}
              numberOfLines={beside ? 4 : 2}
            >
              {homeScreenTitle(screen)}
            </HomeText>
            <HomeText variant="small" color={palette.heroSoft} numberOfLines={1}>
              {words}
            </HomeText>
          </View>
        </View>
        {task ? (
          <HomeButton
            label={t`Review`}
            tone="hero"
            size="small"
            onPress={() => nav.openReview(task)}
          />
        ) : null}
      </View>
    </View>
  );
}

export function ScreenTile({
  agent,
  screen,
  visible,
  onOpen,
  style,
}: ScreenProps & { style?: StyleProp<ViewStyle> }) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const glass = useGlass();
  const words = useScreenWords({ agent, screen });
  const [live, setLive] = useState(false);
  const label = useScreenLabel(screen, words, live);
  const idle = screen.state === "idle";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t`Opens this screen`}
      onPress={onOpen}
      style={({ pressed }) => [style, pressed && styles.pressed]}
    >
      <HomeCard style={[styles.tile, { borderColor: glass ? palette.glass.edge : palette.card }]}>
        <ScreenPicture
          agent={agent}
          screen={screen}
          visible={visible}
          aspectRatio={1.46}
          radius={17}
          onLive={setLive}
        />
        <View style={styles.tileRow}>
          <View style={idle && styles.faded}>
            <Face agent={agent} size={30} />
          </View>
          <View style={styles.words}>
            <HomeText variant="section" color={idle ? palette.done : palette.ink} numberOfLines={2}>
              {homeScreenTitle(screen)}
            </HomeText>
            <HomeText
              variant="small"
              color={
                screen.state === "needs_you" ? palette.warn : idle ? palette.done : palette.soft
              }
              numberOfLines={agent.browser.unread ? 2 : 1}
              style={screen.state === "needs_you" && styles.strong}
            >
              {words}
            </HomeText>
          </View>
        </View>
      </HomeCard>
    </Pressable>
  );
}

function Face({ agent: { bot }, size }: { agent: AgentBrowser; size: number }) {
  return (
    <BotAvatar
      color={bot.color}
      avatarSet={bot.avatarSet}
      identity={bot.id}
      size={size}
      activity="idle"
    />
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  faded: { opacity: 0.5 },
  strong: { fontWeight: "600" },
  words: { flex: 1, minWidth: 0 },
  hero: {
    marginHorizontal: HOME_CARD_INSET,
    borderRadius: 26,
    borderWidth: 1,
    padding: 6,
    paddingBottom: 0,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 9,
    paddingVertical: 12,
  },
  heroWords: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  heroBeside: { flexDirection: "row", paddingBottom: 6 },
  heroPicture: { flex: 1.8 },
  heroColumn: { flex: 1, minWidth: 0, justifyContent: "space-between", gap: 16, padding: 18 },
  heroStack: { flexShrink: 1, gap: 14 },
  stackWords: { gap: 4 },
  tile: {
    flexGrow: 1,
    marginHorizontal: 0,
    borderRadius: 22,
    borderWidth: 1,
    padding: 5,
    paddingBottom: 0,
  },
  tileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 7,
    paddingTop: 9,
    paddingBottom: 11,
  },
});
