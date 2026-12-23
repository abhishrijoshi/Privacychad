import { useLingui } from "@lingui/react/macro";
import type { HomeTask } from "@rakazo/core";
import type { ReactNode } from "react";
import { createContext, use, useLayoutEffect, useState } from "react";
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { MobileBot } from "../../../lib/api/mobile-types";
import { useGlass, useHomePalette } from "../../../lib/home/use-home-look";
import { BotAvatar } from "../../bots/bot-avatar";
import { HomeButton, HomeIconButton, HomeSheet, HomeText } from "../ui";

/** Commands and tool arguments. */
export const CODE_FONT = Platform.OS === "ios" ? "Menlo" : "monospace";

const FooterSlot = createContext<(footer: ReactNode) => void>(() => undefined);

/**
 * The one sheet that stays open while reviews take each other's place in it. Its children keep
 * their identity when only the buttons change, so a review handing over its buttons is not drawn
 * again for it.
 */
export function ReviewSheetFrame({
  id,
  onClose,
  children,
}: {
  /** Which review is on show. */
  id: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const [footer, setFooter] = useState<ReactNode>(null);
  return (
    <HomeSheet label={t`Review`} onClose={onClose} footer={footer} contentKey={id}>
      <FooterSlot value={setFooter}>{children}</FooterSlot>
    </HomeSheet>
  );
}

/** One review's content and buttons: in the open sheet on a phone, plain on a wide window. */
export function ReviewFrame({
  panel,
  footer,
  children,
}: {
  panel: boolean;
  footer: ReactNode;
  children: ReactNode;
}) {
  const setFooter = use(FooterSlot);
  useLayoutEffect(() => {
    if (!panel) setFooter(footer);
  });
  return panel ? <PanelFrame footer={footer}>{children}</PanelFrame> : children;
}

function PanelFrame({ footer, children }: { footer: ReactNode; children: ReactNode }) {
  const keyboard = useReanimatedKeyboardAnimation();
  const lift = useAnimatedStyle(() => ({
    paddingBottom: Math.max(22, -keyboard.height.value),
  }));
  return (
    <Animated.View style={[styles.panel, lift]}>
      <ScrollView
        style={styles.panelScroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
      {footer}
    </Animated.View>
  );
}

/** Which one this is, who asks and what for, and the way out. */
export function ReviewHeader({
  task,
  bot,
  place,
  onClose,
}: {
  task: HomeTask;
  bot: Pick<MobileBot, "id" | "color" | "avatarSet"> | undefined;
  /** This task among those that need the person, when there are more. */
  place: { index: number; total: number } | null;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const glass = useGlass();
  const name = task.botName;
  const asks = task.waitingMessageId !== null;
  const title = task.title;
  const index = place ? place.index + 1 : 0;
  const total = place?.total ?? 0;
  return (
    <View style={styles.header}>
      <View style={styles.bar}>
        {place ? (
          <View
            style={[styles.chip, { backgroundColor: glass ? palette.glass.quiet : palette.quiet }]}
          >
            <HomeText variant="small" style={styles.chipLabel}>
              {t`${index} of ${total}`}
            </HomeText>
          </View>
        ) : (
          <View />
        )}
        <HomeIconButton
          filled
          size={40}
          label={t`Close`}
          icon={{ ios: "xmark", android: "close" }}
          onPress={onClose}
        />
      </View>
      <View style={styles.who}>
        {bot ? (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <BotAvatar
              size={42}
              color={bot.color}
              identity={bot.id}
              avatarSet={bot.avatarSet}
              motion="static"
            />
          </View>
        ) : null}
        <View style={styles.whoText}>
          <HomeText style={styles.name}>
            {name
              ? asks
                ? t`${name} is asking`
                : t`${name} needs you`
              : asks
                ? t`Your agent is asking`
                : t`Your agent needs you`}
          </HomeText>
          <HomeText variant="small" color={palette.soft} numberOfLines={2}>
            {!task.ticketId
              ? t`From your chat`
              : asks
                ? t`For your task, ${title}`
                : t`About your task`}
          </HomeText>
        </View>
      </View>
    </View>
  );
}

/** The question, large. */
export function ReviewTitle({ children }: { children: string }) {
  return (
    <HomeText variant="ask" accessibilityRole="header" style={styles.title}>
      {children}
    </HomeText>
  );
}

/** Where the words sit that people must be able to read: solid enough even on glass. */
export function ReadableBox({ children }: { children: ReactNode }) {
  const palette = useHomePalette();
  const glass = useGlass();
  return (
    <View style={[styles.box, { backgroundColor: glass ? palette.glass.solid : palette.page }]}>
      {children}
    </View>
  );
}

/** A name and its value, such as To and the address. */
export function ReviewField({ label, children }: { label: string; children: ReactNode }) {
  const palette = useHomePalette();
  const { fontScale } = useWindowDimensions();
  return (
    <View style={[styles.field, fontScale > LARGE_TEXT && styles.fieldStacked]}>
      <HomeText style={styles.fieldLabel} color={palette.soft}>
        {label}
      </HomeText>
      <View style={styles.fieldValue}>{children}</View>
    </View>
  );
}

/** Above this text size, a name and its value no longer fit beside each other. */
const LARGE_TEXT = 1.2;

/** The two answers: no at the start, yes at the end and wider, or on top when they do not fit. */
export function ReviewButtons({
  no,
  yes,
}: {
  no?: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean };
  yes?: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean };
}) {
  return (
    <View style={styles.buttons}>
      {no ? <HomeButton tone="quiet" {...no} style={styles.no} /> : null}
      {yes ? <HomeButton {...yes} style={styles.yes} /> : null}
    </View>
  );
}

/** Something the person needs to know now: a failure, or why a button is off. */
export function ReviewNotice({ children, bad = false }: { children: string; bad?: boolean }) {
  const palette = useHomePalette();
  return (
    <HomeText
      variant="small"
      color={bad ? palette.bad : palette.soft}
      accessibilityLiveRegion="polite"
      accessibilityRole={bad ? "alert" : undefined}
      style={styles.notice}
    >
      {children}
    </HomeText>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, paddingHorizontal: 22, paddingTop: 20, gap: 14 },
  panelScroll: { flex: 1 },
  header: { gap: 12 },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  chip: { borderRadius: 15, paddingHorizontal: 12, paddingVertical: 5 },
  chipLabel: { fontWeight: "600" },
  who: { flexDirection: "row", alignItems: "center", gap: 12 },
  whoText: { flex: 1 },
  name: { fontWeight: "600" },
  title: { fontSize: 27, lineHeight: 32, fontWeight: "600", marginTop: 14, marginBottom: 14 },
  box: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 14, gap: 10, marginBottom: 12 },
  field: { flexDirection: "row", gap: 10, paddingVertical: 5 },
  fieldStacked: { flexDirection: "column", gap: 2 },
  fieldLabel: { minWidth: 66, fontWeight: "400" },
  fieldValue: { flex: 1 },
  buttons: { flexDirection: "row", flexWrap: "wrap-reverse", gap: 8 },
  no: { flexGrow: 1, maxWidth: "100%" },
  yes: { flexGrow: 3, maxWidth: "100%" },
  notice: { paddingVertical: 4 },
});
