import { useLingui } from "@lingui/react/macro";
import type { BotBrowserTab } from "@rakazo/contracts";
import { isRunWorking, resolvePersonaColorDef } from "@rakazo/core";
import { botBrowserStatus, browserTabName } from "@rakazo/i18n/browser-tabs";
import { typeScale } from "@rakazo/ui-tokens";
import { mixColor } from "@rakazo/ui-tokens/themes";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { withAlpha } from "../../lib/appearance/ripple";
import { mobileBotAvatarPresentation } from "../../lib/bots/bot-avatar";
import type { AgentBrowser } from "../../lib/computers/all-browsers";
import { native, useMobileTokens, useThemedStyles } from "../../lib/native/native";
import { queryClient, rpcQuery } from "../../lib/query/query";
import { BotAvatar } from "../bots/bot-avatar";
import { NativeActionButton } from "../native/native-action-button";
import { NativeSymbol } from "../native/native-symbol";

/** A closed section shows this many tabs. */
const PREVIEW_TABS = 2;

/** The bot's own color; a bot with a picture for an avatar gets the one its name would. */
function agentColor(bot: AgentBrowser["bot"]): string {
  const look = mobileBotAvatarPresentation(bot.color);
  return "color" in look && look.color ? look.color : resolvePersonaColorDef(bot.id).hex;
}

/** One bot's browser: its last two tabs, or once tapped, all of them. */
export function AgentBrowserSection({
  agent,
  expanded,
  collapsed,
  onToggle,
  onOpenTab,
  onOpenBrowser,
}: {
  agent: AgentBrowser;
  expanded: boolean;
  /** Another section is open, so this one keeps only its name. */
  collapsed: boolean;
  onToggle: () => void;
  onOpenTab: (tab: BotBrowserTab) => void;
  onOpenBrowser: () => void;
}) {
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const tokens = useMobileTokens();
  const { bot, browser, spaceId } = agent;
  const color = agentColor(bot);
  const status = botBrowserStatus(browser, isRunWorking(bot.status));
  const tabs = expanded ? browser.tabs : collapsed ? [] : browser.tabs.slice(0, PREVIEW_TABS);
  const header = (
    <View style={styles.header}>
      <BotAvatar
        color={bot.color}
        avatarSet={bot.avatarSet}
        identity={bot.id}
        status={bot.status}
        size={36}
      />
      <View style={styles.names}>
        <Text numberOfLines={1} style={styles.name}>
          {bot.name}
        </Text>
        <Text
          numberOfLines={1}
          style={[styles.status, { color: mixColor(color, tokens.foreground, 0.4) }]}
        >
          {status}
        </Text>
      </View>
      <NativeSymbol
        ios={expanded ? "chevron.up" : "chevron.down"}
        android={expanded ? "chevron-up" : "chevron-down"}
        size={18}
        color={native.secondaryLabel}
      />
    </View>
  );
  const grid =
    tabs.length > 0 ? (
      <View style={styles.grid}>
        {tabs.map((tab, index) => {
          const name = browserTabName(tab);
          const body = (
            <>
              <TabPicture spaceId={spaceId} botId={bot.id} tab={tab} open={browser.open} />
              <Text
                numberOfLines={1}
                style={[styles.tabName, !browser.open && styles.tabNameAsleep]}
              >
                {name}
              </Text>
            </>
          );
          // A browser's last tabs have no id of their own, and never reorder.
          const key = tab.id ?? index;
          return expanded ? (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={name}
              onPress={() => onOpenTab(tab)}
              style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]}
            >
              {body}
            </Pressable>
          ) : (
            <View key={key} style={styles.tab}>
              {body}
            </View>
          );
        })}
      </View>
    ) : null;
  const frame = [
    styles.section,
    { borderColor: withAlpha(color, 0.5), backgroundColor: withAlpha(color, 0.1) },
  ];
  const toggle = {
    accessibilityRole: "button" as const,
    accessibilityLabel: `${bot.name}, ${status}`,
    accessibilityState: { expanded },
    onPress: onToggle,
  };
  // Closed, the whole section opens it, pictures included.
  if (!expanded)
    return (
      <Pressable {...toggle} style={({ pressed }) => [frame, pressed && styles.sectionPressed]}>
        {header}
        {grid}
      </Pressable>
    );
  return (
    <View style={frame}>
      <Pressable {...toggle}>{header}</Pressable>
      {grid}
      <NativeActionButton
        label={t`Open ${bot.name}'s browser`}
        prominence="secondary"
        fill
        onPress={onOpenBrowser}
      />
    </View>
  );
}

/** A still of the tab, read while its section is on screen and kept nowhere. */
function TabPicture({
  spaceId,
  botId,
  tab,
  open,
}: {
  spaceId: string;
  botId: string;
  tab: BotBrowserTab;
  open: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const { data, refetch } = useQuery(
    {
      ...rpcQuery("computer/browserTabImage", { botId, tabId: tab.id ?? "" }, spaceId),
      enabled: open && tab.id !== null,
      staleTime: 15_000,
      gcTime: 0,
      refetchOnMount: "always",
    },
    queryClient,
  );
  // A tab that was never in front may draw too late for the first still.
  const undrawn = data !== undefined && !data.image;
  const askedAgain = useRef(false);
  useEffect(() => {
    if (!undrawn || askedAgain.current) return;
    askedAgain.current = true;
    void refetch();
  }, [undrawn, refetch]);
  return (
    <View style={[styles.picture, !open && styles.pictureAsleep]}>
      {data?.image ? (
        <Image
          source={{ uri: data.image }}
          // Android keeps decoded pictures only in memory for data addresses.
          fadeDuration={0}
          resizeMode="cover"
          style={styles.image}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <NativeSymbol ios="globe" android="globe-outline" size={22} color={native.tertiaryLabel} />
      )}
    </View>
  );
}

function createStyles() {
  return StyleSheet.create({
    section: { borderRadius: 20, borderWidth: 1, padding: 12, gap: 12 },
    sectionPressed: { opacity: 0.75 },
    header: { flexDirection: "row", alignItems: "center", gap: 10 },
    names: { flex: 1, minWidth: 0 },
    name: { ...typeScale.body, fontWeight: "600", color: native.label },
    status: { ...typeScale.caption },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    // Two to a row: half the width, less half the gap.
    tab: { flexBasis: "45%", flexGrow: 1, maxWidth: "48.5%", gap: 6 },
    tabPressed: { opacity: 0.7 },
    tabName: { ...typeScale.caption, color: native.label },
    tabNameAsleep: { color: native.secondaryLabel },
    picture: {
      aspectRatio: 1.5,
      borderRadius: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: native.separator,
      backgroundColor: native.groupedCell,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    pictureAsleep: { opacity: 0.5 },
    image: { position: "absolute", top: 0, start: 0, end: 0, aspectRatio: 1.38 },
  });
}
