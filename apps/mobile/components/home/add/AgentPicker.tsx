import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useGlass, useHomePalette } from "../../../lib/home/use-home-look";
import { hapticSelection } from "../../../lib/native/haptics";
import { BotAvatar } from "../../bots/bot-avatar";
import { HOME_GUTTER, HomeText } from "../ui";

/** A description that fits under a face. A longer one is read out, not cut off on screen. */
const SHORT_DESCRIPTION = 18;

/** Every agent in one row that slides. Nobody is picked until the person taps someone. */
export function AgentPicker({
  bots,
  picked,
  onPick,
}: {
  bots: readonly Bot[];
  picked: string | null;
  onPick: (botId: string) => void;
}) {
  const { t } = useLingui();
  return (
    <View style={styles.section}>
      <HomeText variant="section" accessibilityRole="header" style={styles.question}>
        {t`Who should do it?`}
      </HomeText>
      <View accessibilityRole="radiogroup" accessibilityLabel={t`Who should do it?`}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.row}
        >
          {bots.map((bot) => (
            <Agent key={bot.id} bot={bot} picked={bot.id === picked} onPick={onPick} />
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

function Agent({
  bot,
  picked,
  onPick,
}: {
  bot: Bot;
  picked: boolean;
  onPick: (botId: string) => void;
}) {
  const palette = useHomePalette();
  const glass = useGlass();
  const { fontScale } = useWindowDimensions();
  const description = bot.description.trim();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={bot.name}
      accessibilityHint={description || undefined}
      accessibilityState={{ checked: picked }}
      onPress={() => {
        hapticSelection();
        onPick(bot.id);
      }}
      style={({ pressed }) => [
        styles.agent,
        { maxWidth: 110 * Math.max(1, fontScale) },
        picked && {
          backgroundColor: glass ? palette.glass.quiet : palette.quiet,
          borderColor: palette.pick,
        },
        pressed && styles.pressed,
      ]}
    >
      <BotAvatar color={bot.color} avatarSet={bot.avatarSet} identity={bot.id} size={46} />
      <HomeText variant="section" numberOfLines={1} style={styles.name}>
        {bot.name}
      </HomeText>
      {description && description.length <= SHORT_DESCRIPTION ? (
        <HomeText variant="small" numberOfLines={1} color={palette.soft}>
          {description}
        </HomeText>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: 5 },
  question: { paddingHorizontal: HOME_GUTTER },
  row: { paddingHorizontal: 16, gap: 1 },
  agent: {
    minWidth: 66,
    alignItems: "center",
    paddingTop: 9,
    paddingBottom: 8,
    paddingHorizontal: 4,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: "transparent",
  },
  name: { marginTop: 5 },
  pressed: { opacity: 0.72 },
});
