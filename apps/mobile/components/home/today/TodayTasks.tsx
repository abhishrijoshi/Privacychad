import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import type { HomeTask } from "@rakazo/core";
import { memo } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { useHomeNav } from "../../../lib/home/home-nav";
import { useGlass, useHomePalette } from "../../../lib/home/use-home-look";
import { useWaitingAsk } from "../../../lib/home/use-waiting-ask";
import { BotAvatar } from "../../bots/bot-avatar";
import { NativeSymbol } from "../../native/native-symbol";
import { HOME_CARD_INSET, HOME_GUTTER, HomeButton, HomeCard, HomeText } from "../ui";
import { taskStatus, waitingWords } from "./today-words";

type TaskProps = { task: HomeTask; bot: Bot | undefined };

/** The first thing that needs the person. */
export const HeroTask = memo(function HeroTask({ task, bot }: TaskProps) {
  const { t } = useLingui();
  const nav = useHomeNav();
  const palette = useHomePalette();
  const edge = useCardEdge();
  const words = waitingWords(task, useWaitingAsk(task).review);
  return (
    <View style={[styles.hero, { backgroundColor: palette.hero }, edge]}>
      <View style={styles.heroTop}>
        <Face bot={bot} size={28} />
        <HomeText
          variant="small"
          color={palette.heroInk}
          numberOfLines={1}
          style={[styles.grow, styles.heroName]}
        >
          {task.botName}
        </HomeText>
        <View style={[styles.chip, { backgroundColor: palette.heroChip }]}>
          <HomeText variant="small" color={palette.heroOnChip} style={styles.chipText}>
            {t`Needs you`}
          </HomeText>
        </View>
      </View>
      <View style={styles.heroTitle}>
        <HomeText
          variant="heading"
          color={palette.heroInk}
          numberOfLines={3}
          style={[styles.growWide, styles.heroHeading]}
        >
          {words.title}
        </HomeText>
        {words.amount ? (
          <HomeText variant="heading" color={palette.heroInk} style={styles.heroHeading}>
            {words.amount}
          </HomeText>
        ) : null}
      </View>
      {words.detail ? (
        <HomeText
          variant="small"
          color={palette.heroSoft}
          numberOfLines={3}
          style={styles.heroDetail}
        >
          {words.detail}
        </HomeText>
      ) : null}
      <HomeButton
        label={t`Review`}
        accessibilityHint={words.title}
        tone="hero"
        size="small"
        style={styles.heroButton}
        onPress={() => nav.openReview(task)}
      />
    </View>
  );
});

/** Everything else that needs the person. */
export const AskTask = memo(function AskTask({ task, bot }: TaskProps) {
  const { t } = useLingui();
  const nav = useHomeNav();
  const palette = useHomePalette();
  const edge = useCardEdge();
  const { title, detail, amount } = waitingWords(task, useWaitingAsk(task).review);
  const small = detail && amount ? t`${detail}, ${amount}` : (detail ?? amount ?? task.botName);
  return (
    <HomeCard style={[styles.ask, edge]}>
      <Face bot={bot} size={36} />
      <View style={styles.grow}>
        <HomeText numberOfLines={3} style={styles.askTitle}>
          {title}
        </HomeText>
        {small ? (
          <HomeText variant="small" color={palette.soft} numberOfLines={2}>
            {small}
          </HomeText>
        ) : null}
      </View>
      <HomeButton
        label={t`Review`}
        accessibilityHint={title}
        size="small"
        onPress={() => nav.openReview(task)}
      />
    </HomeCard>
  );
});

/** A task an agent works on, will work on, or has finished. */
export const TaskLine = memo(function TaskLine({ task, bot }: TaskProps) {
  const { t } = useLingui();
  const nav = useHomeNav();
  const palette = useHomePalette();
  const done = task.state === "done";
  const urgent = task.priority === "urgent" && !done;
  const status = taskStatus(task);
  const urgentWord = t`Urgent`;
  const opens = Boolean(task.botId || task.groupId);
  const spoken = [
    task.title,
    status,
    task.botName && !status.includes(task.botName) ? task.botName : null,
    urgent ? urgentWord : null,
  ];
  return (
    <Pressable
      accessible
      accessibilityRole={opens ? "button" : "text"}
      accessibilityLabel={spoken.filter(Boolean).join(", ")}
      accessibilityHint={opens ? t`Opens the chat` : undefined}
      onPress={opens ? () => nav.openChat(task) : undefined}
      style={({ pressed }) => [styles.line, pressed && opens && styles.pressed]}
    >
      <View style={done && styles.doneFace}>
        <Face bot={bot} size={36} />
      </View>
      <View style={styles.grow}>
        <HomeText color={done ? palette.done : palette.ink} numberOfLines={2}>
          {task.title}
        </HomeText>
        <HomeText variant="small" color={done ? palette.done : palette.soft} numberOfLines={1}>
          {status}
        </HomeText>
      </View>
      {urgent ? (
        <View style={styles.urgent}>
          <NativeSymbol ios="arrow.up" android="arrow-up" size={15} color={palette.ink} />
          <HomeText variant="small" style={styles.urgentText}>
            {urgentWord}
          </HomeText>
        </View>
      ) : null}
    </Pressable>
  );
});

/** The agent's own face, or a plain circle while the agent is unknown or not picked. */
function Face({ bot, size }: { bot: Bot | undefined; size: number }) {
  const palette = useHomePalette();
  if (!bot)
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette.quiet,
        }}
      />
    );
  return <BotAvatar color={bot.color} avatarSet={bot.avatarSet} identity={bot.id} size={size} />;
}

/** With glass on, cards get the thin light line that glass has. */
function useCardEdge(): StyleProp<ViewStyle> {
  const palette = useHomePalette();
  const glass = useGlass();
  return glass && palette.dark ? { borderWidth: 1, borderColor: palette.glass.edge } : null;
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  growWide: { flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  hero: { marginHorizontal: HOME_CARD_INSET, marginBottom: 9, borderRadius: 26, padding: 18 },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 9 },
  heroName: { fontWeight: "500" },
  chip: { borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3 },
  chipText: { fontSize: 13, lineHeight: 17, fontWeight: "600" },
  heroTitle: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 12 },
  heroHeading: { fontSize: 19, lineHeight: 24 },
  heroDetail: { fontSize: 15, lineHeight: 20, marginTop: 3 },
  heroButton: { marginTop: 13 },
  ask: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    marginBottom: 9,
    paddingVertical: 13,
    paddingStart: 18,
    paddingEnd: 13,
  },
  askTitle: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 54,
    paddingVertical: 7,
    paddingHorizontal: HOME_GUTTER,
  },
  doneFace: { opacity: 0.45 },
  urgent: { flexDirection: "row", alignItems: "center", gap: 3 },
  urgentText: { fontWeight: "600" },
  pressed: { opacity: 0.72 },
});
