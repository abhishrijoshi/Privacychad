import { useLingui } from "@lingui/react/macro";
import { TICKET_DESCRIPTION_MAX_LENGTH } from "@rakazo/contracts";
import { HOME_PRIORITIES } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { errorText } from "../../../lib/api/user-error";
import type { HomeData } from "../../../lib/home/use-home-data";
import { useHomePalette } from "../../../lib/home/use-home-look";
import {
  changeTaskDraft,
  startTaskDraft,
  taskDraft,
  useStartTask,
} from "../../../lib/home/use-start-task";
import { queryClient, rpcQuery } from "../../../lib/query/query";
import { NativeSymbol } from "../../native/native-symbol";
import {
  HomeButton,
  HomeIconButton,
  HomeSheet,
  HomeText,
  PANEL_WINDOW,
  Segmented,
  useGlassEdge,
} from "../ui";
import { AgentPicker } from "./AgentPicker";
import { useTaskDictation } from "./use-task-dictation";

/** Say it, pick who, start. The rest of the sheet appears once there are words. */
export function AddTaskSheet({
  data,
  text: openedWith,
  onClose,
}: {
  data: HomeData;
  text?: string;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const router = useRouter();
  const palette = useHomePalette();
  const edge = useGlassEdge();
  const { width, height, fontScale } = useWindowDimensions();
  const { text, botId, priority, starting, error } = useStartTask(openedWith);
  const dictation = useTaskDictation();
  const botsRead = useQuery(rpcQuery("bots/list"), queryClient);
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  if (botsRead.isSuccess && data.bots.length === 0) {
    return (
      <HomeSheet
        label={t`Add task`}
        onClose={onClose}
        footer={
          <HomeButton
            label={t`Create an agent`}
            onPress={() => {
              onClose();
              router.push("/new-bot");
            }}
          />
        }
      >
        <View style={[styles.top, styles.emptyTop]}>
          <HomeText variant="ask" style={styles.grow}>
            {t`Create your first agent, then give it a task.`}
          </HomeText>
          <HomeIconButton label={t`Close`} icon={CLOSE} size={36} filled onPress={onClose} />
        </View>
      </HomeSheet>
    );
  }

  const listening = dictation.status === "listening";
  const transcribing = dictation.status === "transcribing";
  const hasText = text.trim().length > 0;
  // An agent that was deleted meanwhile is no longer picked.
  const picked = data.bots.some((bot) => bot.id === botId) ? botId : null;

  async function start() {
    if (await startTaskDraft()) {
      if (open.current) onClose();
      return;
    }
    // Closed meanwhile: the words are kept, but nothing on screen would say so.
    const reason = taskDraft().error;
    if (!open.current && reason) Alert.alert(t`Your task did not start`, reason);
  }

  // Little is left above the keyboard: the faces must still show, or Start looks broken.
  const tight = height / fontScale < 620;

  const hearing =
    listening || transcribing ? (
      <HomeText variant="small" color={palette.soft} accessibilityLiveRegion="polite">
        {listening ? t`Listening…` : t`Writing down what you said…`}
      </HomeText>
    ) : null;

  return (
    <HomeSheet
      label={t`Add task`}
      onClose={onClose}
      // The row of agents reaches both edges of the sheet, so this sheet scrolls itself.
      scroll={false}
      footer={
        hasText ? (
          <View style={styles.footer}>
            {error ? (
              <HomeText
                variant="small"
                color={palette.bad}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={styles.inset}
              >
                {error}
              </HomeText>
            ) : null}
            <View style={styles.startRow}>
              <Segmented
                label={t`Priority`}
                options={HOME_PRIORITIES.map((value) => ({
                  value,
                  label: { low: t`Low`, normal: t`Normal`, urgent: t`Urgent` }[value],
                }))}
                value={priority}
                onChange={(value) => changeTaskDraft({ priority: value })}
              />
              <HomeButton
                label={error ? t`Try again` : t({ message: "Start", context: "task" })}
                accessibilityHint={picked ? undefined : t`Pick who should do it first`}
                disabled={!picked}
                busy={starting || transcribing}
                onPress={() => {
                  if (listening) dictation.finish(() => void start());
                  else void start();
                }}
                style={[styles.grow, styles.start]}
              />
            </View>
          </View>
        ) : (
          <View style={styles.talkRow}>
            <View style={[styles.grow, styles.inset]}>{hearing}</View>
            {dictation.unavailable ? null : (
              <HomeButton
                label={listening ? t`Stop` : t`Talk`}
                icon={listening ? STOP : MIC}
                busy={transcribing}
                onPress={dictation.toggle}
              />
            )}
          </View>
        )
      }
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.top}>
          <TextInput
            autoFocus
            multiline
            accessibilityLabel={t`What do you need done?`}
            placeholder={t`What do you need done?`}
            placeholderTextColor={palette.soft}
            selectionColor={palette.pick}
            cursorColor={palette.pick}
            maxLength={TICKET_DESCRIPTION_MAX_LENGTH}
            value={text}
            onChangeText={(value) => changeTaskDraft({ text: value })}
            style={[
              styles.field,
              {
                color: palette.ink,
                minHeight: hasText ? 0 : 104,
                // Long text scrolls inside the field, so who and Start stay within reach.
                maxHeight: tight ? LINE * fontScale * 2 : height * 0.2,
              },
            ]}
          />
          <View
            style={[styles.controls, (tight || width >= PANEL_WINDOW) && styles.controlsBeside]}
          >
            <HomeIconButton label={t`Close`} icon={CLOSE} size={36} filled onPress={onClose} />
            {hasText && !dictation.unavailable ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={listening ? t`Stop dictating` : t`Talk`}
                accessibilityState={{ busy: transcribing, disabled: transcribing || starting }}
                disabled={transcribing || starting}
                hitSlop={4}
                onPress={dictation.toggle}
                style={({ pressed }) => [
                  styles.mic,
                  { backgroundColor: palette.strong },
                  edge,
                  pressed && styles.pressed,
                ]}
              >
                {transcribing ? (
                  <ActivityIndicator size="small" color={palette.onStrong} />
                ) : (
                  <NativeSymbol
                    {...(listening ? STOP : MIC)}
                    size={listening ? 16 : 20}
                    color={palette.onStrong}
                  />
                )}
              </Pressable>
            ) : null}
          </View>
        </View>
        {hasText ? (
          <>
            {hearing ? <View style={styles.gutter}>{hearing}</View> : null}
            {data.bots.length > 0 ? (
              <AgentPicker
                bots={data.bots}
                picked={picked}
                onPick={(id) => changeTaskDraft({ botId: id })}
              />
            ) : botsRead.isError ? (
              <View style={[styles.gutter, styles.failed]}>
                <HomeText variant="small" color={palette.soft} style={styles.grow}>
                  {errorText(botsRead.error, t`Could not load your agents.`)}
                </HomeText>
                <HomeButton
                  label={t`Try again`}
                  tone="quiet"
                  size="small"
                  busy={botsRead.isFetching}
                  onPress={() => void botsRead.refetch()}
                />
              </View>
            ) : (
              <ActivityIndicator
                accessibilityLabel={t`Loading your agents`}
                color={palette.soft}
                style={styles.loading}
              />
            )}
          </>
        ) : null}
      </ScrollView>
    </HomeSheet>
  );
}

const LINE = 31;
const CLOSE = { ios: "xmark", android: "close" } as const;
const MIC = { ios: "mic", android: "mic-outline" } as const;
const STOP = { ios: "stop.fill", android: "stop" } as const;

const styles = StyleSheet.create({
  // Out of the sheet's own side padding, so what slides sideways is not cut short of the edge.
  scroll: { flexGrow: 0, flexShrink: 1, marginHorizontal: -16 },
  content: { gap: 6 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 16 },
  emptyTop: { paddingHorizontal: 6 },
  grow: { flexGrow: 1, flexShrink: 1 },
  field: {
    flex: 1,
    paddingHorizontal: 6,
    paddingTop: 2,
    paddingBottom: 0,
    fontSize: 24,
    lineHeight: LINE,
    fontWeight: "500",
    letterSpacing: -0.5,
    textAlignVertical: "top",
  },
  controls: { alignItems: "center", gap: 8 },
  controlsBeside: { flexDirection: "row-reverse" },
  mic: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.72 },
  gutter: { paddingHorizontal: 22 },
  failed: { flexDirection: "row", alignItems: "center", gap: 12 },
  loading: { paddingVertical: 30 },
  inset: { paddingHorizontal: 6 },
  footer: { gap: 10 },
  startRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  // It grows to fill the row, so the padding only decides when it moves to a row of its own.
  start: { paddingHorizontal: 14 },
  talkRow: { flexDirection: "row", alignItems: "center", gap: 10 },
});
