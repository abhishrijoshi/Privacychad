import { useLingui } from "@lingui/react/macro";
import { allBrowsersSummary } from "@rakazo/i18n/browser-tabs";
import { typeScale } from "@rakazo/ui-tokens";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import { androidRipple } from "../../lib/appearance/ripple";
import { loadSpaceBrowsers } from "../../lib/computers/all-browsers";
import type { InboxSpace } from "../../lib/inbox/inbox-spaces";
import { native, useThemedStyles } from "../../lib/native/native";
import { accountQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { BotAvatar } from "../bots/bot-avatar";
import { NativeSymbol } from "../native/native-symbol";

const AVATARS_SHOWN = 4;

/** Above the chats: how many browser tabs the bots have open, and the way to see them all. */
export function AllBrowsersRow({
  spaces,
  shown,
  onPress,
}: {
  spaces: readonly Pick<InboxSpace, "id" | "bots">[];
  shown: boolean;
  onPress: () => void;
}) {
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const bots = spaces.flatMap((space) => space.bots.map((bot) => bot.id));
  const read = accountQuery(`all-browsers-row:${[...bots].sort().join(",")}`, () =>
    loadSpaceBrowsers(spaces),
  );
  const { data, refetch } = useScreenQuery(read, { enabled: shown && bots.length > 0 });
  useSpaceChanges("runs", () => refetch(), shown, { onForeground: false });
  // No bot here has a browser of its own, or the server is from before this row.
  if (!data?.length) return null;
  const summary = allBrowsersSummary(data.map(({ browser }) => browser));
  const open = data.filter(({ browser }) => browser.open && browser.tabs.length > 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t`All browsers`}
      accessibilityValue={{ text: summary }}
      android_ripple={androidRipple()}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      testID="inbox-all-browsers"
    >
      <NativeSymbol ios="globe" android="globe-outline" size={22} color={native.secondaryLabel} />
      <View style={styles.text}>
        <Text numberOfLines={1} style={styles.title}>{t`All browsers`}</Text>
        <Text numberOfLines={1} style={styles.summary}>
          {summary}
        </Text>
      </View>
      <View style={styles.avatars} accessible={false} importantForAccessibility="no">
        {open.slice(0, AVATARS_SHOWN).map(({ bot }, index) => (
          <View key={bot.id} style={[styles.avatar, index > 0 && styles.overlap]}>
            <BotAvatar
              color={bot.color}
              avatarSet={bot.avatarSet}
              identity={bot.id}
              size={24}
              activity="idle"
            />
          </View>
        ))}
      </View>
      <NativeSymbol
        ios="chevron.right"
        android="chevron-forward"
        size={16}
        color={native.tertiaryLabel}
      />
    </Pressable>
  );
}

function createStyles() {
  return StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      marginHorizontal: 16,
      marginTop: 4,
      marginBottom: 8,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: native.separator,
      backgroundColor: native.groupedCell,
      overflow: "hidden",
    },
    pressed: { backgroundColor: native.fillPressed },
    text: { flex: 1, minWidth: 0 },
    title: { ...typeScale.body, fontWeight: "600", color: native.label },
    summary: { ...typeScale.caption, color: native.secondaryLabel },
    avatars: { flexDirection: "row" },
    avatar: { borderRadius: 14, padding: 2, backgroundColor: native.groupedCell },
    overlap: { marginStart: -8 },
  });
}
