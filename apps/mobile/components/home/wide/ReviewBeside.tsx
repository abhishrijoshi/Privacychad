import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { HomeTask } from "@rakazo/core";
import { useEffect, useEffectEvent, useState } from "react";
import { AccessibilityInfo, I18nManager, StyleSheet, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { HomeData } from "../../../lib/home/use-home-data";
import { useGlass, useHomePalette } from "../../../lib/home/use-home-look";
import { READABLE_COLUMN_WIDTH } from "../../../lib/layout/adaptive-layout";
import { ReviewPanel } from "../review/ReviewSheet";
import { HomeText } from "../ui";
import { reviewId } from "./review-choice";

/** Longer than a double tap. */
const SETTLE_MS = 700;

/** Review in a rounded panel beside the Today list. */
export function ReviewBeside({
  task,
  opened,
  gap,
  data,
  onDone,
}: {
  task: HomeTask | null;
  /** The person pressed Review for this one, rather than it being offered. */
  opened: boolean;
  /** A hinge between the list and the panel. */
  gap: number;
  data: HomeData;
  onDone: () => void;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const glass = useGlass();
  const insets = useSafeAreaInsets();
  const endInset = I18nManager.isRTL ? insets.left : insets.right;
  const keyboard = useReanimatedKeyboardAnimation();
  const place = useAnimatedStyle(() => ({
    marginBottom: Math.max(insets.bottom, -keyboard.height.value) + 16,
  }));
  return (
    <Animated.View
      style={[
        styles.panel,
        { marginTop: insets.top + 12, marginStart: gap + 4, marginEnd: endInset + 16 },
        glass
          ? {
              backgroundColor: palette.glass.sheet,
              borderColor: palette.glass.edge,
              borderTopColor: palette.glass.shine,
              borderWidth: 1,
            }
          : { backgroundColor: palette.card },
        place,
      ]}
    >
      {task ? (
        <OneReview key={reviewId(task)} task={task} opened={opened} data={data} onDone={onDone} />
      ) : data.loading || data.error ? null : (
        <View style={styles.empty}>
          <HomeText color={palette.soft} style={styles.emptyWords}>
            {data.tasks.needsYou.length
              ? t`Choose Review on a task to read it here.`
              : t`Nothing needs you right now.`}
          </HomeText>
        </View>
      )}
    </Animated.View>
  );
}

function OneReview({
  task,
  opened,
  data,
  onDone,
}: {
  task: HomeTask;
  opened: boolean;
  data: HomeData;
  onDone: () => void;
}) {
  const { t } = useLingui();
  // The next task takes this one's place by itself. A second tap meant for the last one must not
  // answer it.
  const [settled, setSettled] = useState(opened);
  useTimeout(() => setSettled(true), settled ? null : SETTLE_MS);
  const { title } = task;
  const say = useEffectEvent(() =>
    AccessibilityInfo.announceForAccessibility(t`${title}, open beside your list`),
  );
  useEffect(() => {
    if (opened) say();
  }, [opened]);
  return (
    <View style={styles.content} pointerEvents={settled || opened ? "auto" : "none"}>
      <ReviewPanel task={task} data={data} onDone={onDone} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, borderRadius: 30, overflow: "hidden" },
  content: { flex: 1, width: "100%", maxWidth: READABLE_COLUMN_WIDTH, alignSelf: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 },
  emptyWords: { textAlign: "center" },
});
