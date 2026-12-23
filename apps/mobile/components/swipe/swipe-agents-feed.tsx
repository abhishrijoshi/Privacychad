import { useLingui } from "@lingui/react/macro";
import type { PrivacySwap } from "@rakazo/contracts";
import { darkTokens } from "@rakazo/ui-tokens";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { rpc } from "../../lib/api/api";
import type { MobileMessage } from "../../lib/api/mobile-types";
import { errorText } from "../../lib/api/user-error";
import type { Latest, Mood, SwipeBot } from "./swipe-order";
import { botMood, keepOrder, latestExchange } from "./swipe-order";
import { hiddenForBot } from "./swipe-privacy";

/**
 * Labs: "TikTok style agents". One bot per full-screen card, swiped vertically, with what you
 * asked, what it answered, what it did, and what it hid from the AI provider. Everything shown
 * comes from the chat itself and the Privacy activity record; nothing here bypasses the guard.
 */

/** The feed is a dark full-screen view in either appearance, like a video feed. */
const c = darkTokens;

const MOOD_COLOR: Record<Mood, string> = {
  needs_you: c.warning,
  working: c.statusWorking,
  stopped: c.destructive,
  done: c.success,
};
/** Quick replies a tap sends as the person's own message to that chat. */
const FOLLOW_UPS = ["Keep going", "Summarize what you did", "What's next?"] as const;

export function SwipeAgentsFeed<T extends SwipeBot>({
  bots,
  privacyActivity,
  onOpenChat,
  onShowList,
}: {
  bots: readonly T[];
  /** Whether the Privacy activity lab is on, so the shield has a record to read. */
  privacyActivity: boolean;
  onOpenChat: (bot: T) => void;
  onShowList: () => void;
}) {
  const { t } = useLingui();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Cards keep their places while the feed is open, so stopping or answering a bot never moves
  // the card on screen away from under the person.
  const placed = useRef<string[] | null>(null);
  const ordered = useMemo(() => {
    const next = keepOrder(placed.current, bots);
    placed.current = next.map((bot) => bot.id);
    return next;
  }, [bots]);
  const [visible, setVisible] = useState(0);
  const [digestOpen, setDigestOpen] = useState(false);
  const onViewable = useRef(({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    const first = viewableItems[0]?.index;
    if (typeof first === "number") setVisible(first);
  }).current;
  const page = height;

  if (!ordered.length) {
    return (
      <View style={[styles.empty, { paddingTop: insets.top }]}>
        <Text style={styles.emptyText}>{t`No agents yet. Start a chat to see it here.`}</Text>
        <Pressable accessibilityRole="button" onPress={onShowList} style={styles.digestButton}>
          <Text style={styles.digestText}>{t`Show list`}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <FlatList
        data={ordered}
        keyExtractor={(bot) => bot.id}
        pagingEnabled
        showsVerticalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={page}
        getItemLayout={(_data, index) => ({ length: page, offset: page * index, index })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        windowSize={3}
        renderItem={({ item, index }) => (
          <AgentSlide
            bot={item}
            height={page}
            // The card on screen and its neighbours load their chat, so a swipe never waits.
            active={Math.abs(index - visible) <= 1}
            privacyActivity={privacyActivity}
            onOpenChat={() => onOpenChat(item)}
          />
        )}
      />
      <View style={[styles.rail, { top: insets.top + 12 }]} pointerEvents="box-none">
        <Pressable accessibilityRole="button" onPress={onShowList} style={styles.digestButton}>
          <Text style={styles.digestText}>{t`List`}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setDigestOpen(true)}
          style={styles.digestButton}
        >
          <Text style={styles.digestText}>{t`Today`}</Text>
        </Pressable>
        <Text style={styles.counter}>
          {visible + 1}/{ordered.length}
        </Text>
      </View>
      <Digest
        open={digestOpen}
        bots={ordered}
        onClose={() => setDigestOpen(false)}
        onOpenChat={(bot) => {
          setDigestOpen(false);
          onOpenChat(bot);
        }}
      />
    </View>
  );
}

function AgentSlide({
  bot,
  height,
  active,
  privacyActivity,
  onOpenChat,
}: {
  bot: SwipeBot;
  height: number;
  active: boolean;
  privacyActivity: boolean;
  onOpenChat: () => void;
}) {
  const { t } = useLingui();
  const insets = useSafeAreaInsets();
  const mood = botMood(bot);
  const [latest, setLatest] = useState<Latest | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"steps" | "privacy" | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const page = await rpc("threads/messages", { botId: bot.id });
      setLatest(latestExchange(page.messages as MobileMessage[]));
      setLoadError(null);
    } catch (error) {
      setLoadError(errorText(error, t`Could not load this chat`));
    }
  }, [bot.id, t]);

  // A card reloads when its bot's chat changes, so a finished task shows its answer.
  useEffect(() => {
    if (active) void load();
  }, [active, load, bot.updatedAt]);

  const send = async (text: string) => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await rpc("threads/send", {
        botId: bot.id,
        text: body,
        clientNonce: `swipe-${bot.id}-${Date.now()}`,
        ...(bot.threadId ? { expectedThreadId: bot.threadId } : {}),
      });
      setDraft("");
      setSent(body);
    } catch (error) {
      setSent(null);
      setLoadError(errorText(error, t`Could not send`));
    } finally {
      setSending(false);
    }
  };

  const moodLabel = {
    needs_you: t`Needs you`,
    working: t`Working…`,
    stopped: t`Stopped`,
    done: t`Done`,
  }[mood];
  const initial = (bot.name.trim()[0] ?? "?").toUpperCase();

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.slide, { height, paddingTop: insets.top + 56, paddingBottom: insets.bottom }]}
    >
      <View style={styles.header}>
        <View style={[styles.avatar, { backgroundColor: bot.color || c.accent }]}>
          <Text style={styles.avatarText}>{initial}</Text>
        </View>
        <View style={styles.headerText}>
          <Text style={styles.name} numberOfLines={1}>
            {bot.name}
          </Text>
          <View style={[styles.pill, { borderColor: MOOD_COLOR[mood] }]}>
            <View style={[styles.dot, { backgroundColor: MOOD_COLOR[mood] }]} />
            <Text style={[styles.pillText, { color: MOOD_COLOR[mood] }]}>{moodLabel}</Text>
          </View>
        </View>
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        {latest === null && !loadError ? <ActivityIndicator color={c.foreground} /> : null}
        {loadError ? <Text style={styles.error}>{loadError}</Text> : null}
        {latest?.asked ? (
          <View style={styles.bubbleUser}>
            <Text style={styles.label}>{t`You asked`}</Text>
            <Text style={styles.userText} numberOfLines={4}>
              {latest.asked}
            </Text>
          </View>
        ) : null}
        {latest?.answer ? (
          <View style={styles.bubbleBot}>
            <Text style={styles.botText} numberOfLines={10}>
              {latest.answer}
            </Text>
          </View>
        ) : latest && !loadError ? (
          <Text style={styles.muted}>{bot.preview || t`Nothing yet.`}</Text>
        ) : null}
        {mood === "needs_you" ? (
          <Pressable accessibilityRole="button" onPress={onOpenChat} style={styles.needsCard}>
            <Text style={styles.needsTitle}>{t`It's waiting for you`}</Text>
            <Text style={styles.needsText}>{t`Open the chat to answer or approve.`}</Text>
          </Pressable>
        ) : null}
        {sent ? <Text style={styles.sent}>{t`Sent: ${sent}`}</Text> : null}
      </ScrollView>

      <View style={styles.actions}>
        <Action label={t`What it did`} onPress={() => setSheet("steps")} />
        <Action label={t`Privacy`} onPress={() => setSheet("privacy")} />
        <Action label={t`Open chat`} onPress={onOpenChat} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips}>
        {FOLLOW_UPS.map((label) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            disabled={sending}
            onPress={() => void send(label)}
            style={styles.chip}
          >
            <Text style={styles.chipText}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.composer}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder={t`Message ${bot.name}`}
          placeholderTextColor={c.faintForeground}
          style={styles.input}
          returnKeyType="send"
          onSubmitEditing={() => void send(draft)}
        />
        <Pressable
          accessibilityRole="button"
          disabled={sending || !draft.trim()}
          onPress={() => void send(draft)}
          style={styles.sendButton}
        >
          <Text style={styles.sendText}>{sending ? "…" : t`Send`}</Text>
        </Pressable>
      </View>

      <Sheet open={sheet === "steps"} title={t`What it did`} onClose={() => setSheet(null)}>
        {latest?.steps.length ? (
          latest.steps.map((step, index) => (
            <Text key={`${index}-${step}`} style={styles.sheetLine}>
              {index + 1}. {step}
            </Text>
          ))
        ) : (
          <Text style={styles.sheetMuted}>{t`No tool steps since your last message.`}</Text>
        )}
      </Sheet>
      <PrivacySheet
        open={sheet === "privacy"}
        enabled={privacyActivity}
        bot={bot}
        onClose={() => setSheet(null)}
      />
    </KeyboardAvoidingView>
  );
}

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.action}>
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

/**
 * What the guard hid for this bot in the last 7 days: the real detail only masked, beside the
 * stand-in the AI provider got. It reads the same record as the Privacy activity page.
 */
function PrivacySheet({
  open,
  enabled,
  bot,
  onClose,
}: {
  open: boolean;
  enabled: boolean;
  bot: SwipeBot;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [swaps, setSwaps] = useState<PrivacySwap[] | null>(null);
  const [partial, setPartial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !enabled) return;
    let live = true;
    void hiddenForBot(bot.name, (cursor) =>
      rpc("privacy/activity", { limit: 100, ...(cursor ? { cursor } : {}) }),
    )
      .then((read) => {
        if (!live) return;
        setSwaps(read.swaps);
        setPartial(read.partial);
      })
      .catch((cause) => {
        if (live) setError(errorText(cause, t`Could not load what was hidden`));
      });
    return () => {
      live = false;
    };
  }, [open, enabled, bot.name, t]);
  return (
    <Sheet open={open} title={t`Hidden from the AI`} onClose={onClose}>
      {!enabled ? (
        <Text style={styles.sheetMuted}>
          {t`Turn on Privacy activity in Labs to see what was hidden from the AI here.`}
        </Text>
      ) : null}
      {error ? <Text style={styles.sheetMuted}>{error}</Text> : null}
      {enabled && swaps === null && !error ? <ActivityIndicator /> : null}
      {/* An empty list means the privacy guard hid nothing: it cannot tell what it did not recognize. */}
      {swaps?.length === 0 && !partial ? (
        <Text style={styles.sheetMuted}>
          {t`Nothing was hidden from the AI here in the last 7 days. Only details the privacy guard recognizes are hidden.`}
        </Text>
      ) : null}
      {partial ? (
        <Text
          style={styles.sheetMuted}
        >{t`Showing only what was hidden in the most recent requests.`}</Text>
      ) : null}
      {swaps?.map((swap) => (
        <View key={`${swap.kind}-${swap.fake}`} style={styles.swapRow}>
          <Text style={styles.swapKind}>{swap.kind}</Text>
          <Text style={styles.swapReal}>{swap.masked}</Text>
          <Text style={styles.swapArrow}>→</Text>
          <Text style={styles.swapFake}>{swap.fake}</Text>
        </View>
      ))}
    </Sheet>
  );
}

/** A summary of every agent: what waits on you, what is running, and what is done. */
function Digest<T extends SwipeBot>({
  open,
  bots,
  onClose,
  onOpenChat,
}: {
  open: boolean;
  bots: readonly T[];
  onClose: () => void;
  onOpenChat: (bot: T) => void;
}) {
  const { t } = useLingui();
  const groups: Array<[Mood, string]> = [
    ["needs_you", t`Needs you`],
    ["working", t`Working`],
    ["stopped", t`Stopped`],
    ["done", t`Done`],
  ];
  return (
    <Sheet open={open} title={t`Today`} onClose={onClose}>
      {groups.map(([mood, label]) => {
        const inGroup = bots.filter((bot) => botMood(bot) === mood);
        if (!inGroup.length) return null;
        return (
          <View key={mood} style={styles.digestGroup}>
            <Text style={[styles.digestHeading, { color: MOOD_COLOR[mood] }]}>
              {label} · {inGroup.length}
            </Text>
            {inGroup.map((bot) => (
              <Pressable key={bot.id} accessibilityRole="button" onPress={() => onOpenChat(bot)}>
                <Text style={styles.sheetLine} numberOfLines={1}>
                  {bot.name}
                  {bot.preview ? ` — ${bot.preview}` : ""}
                </Text>
              </Pressable>
            ))}
          </View>
        );
      })}
    </Sheet>
  );
}

function Sheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useLingui();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle}>{title}</Text>
          <Pressable accessibilityRole="button" onPress={onClose}>
            <Text style={styles.sheetDone}>{t`Done`}</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.sheetBody}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    backgroundColor: c.background,
  },
  emptyText: { color: c.mutedForeground, fontSize: 15, padding: 24, textAlign: "center" },
  slide: { backgroundColor: c.background, paddingHorizontal: 18 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: c.foreground, fontSize: 20, fontWeight: "700" },
  headerText: { flex: 1, gap: 6 },
  name: { color: c.foreground, fontSize: 20, fontWeight: "700" },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 12, fontWeight: "600" },
  body: { flex: 1 },
  bodyContent: { gap: 12, paddingBottom: 12 },
  label: { color: c.faintForeground, fontSize: 12, marginBottom: 4 },
  bubbleUser: { backgroundColor: c.card, borderRadius: 14, padding: 12 },
  userText: { color: c.foreground, fontSize: 15 },
  bubbleBot: { backgroundColor: c.secondary, borderRadius: 14, padding: 14 },
  botText: { color: c.foreground, fontSize: 16, lineHeight: 22 },
  muted: { color: c.mutedForeground, fontSize: 15 },
  error: { color: c.destructive, fontSize: 14 },
  sent: { color: c.success, fontSize: 13 },
  needsCard: { borderColor: c.warning, borderWidth: 1, borderRadius: 14, padding: 14 },
  needsTitle: { color: c.warning, fontSize: 15, fontWeight: "700" },
  needsText: { color: c.foreground, fontSize: 14, marginTop: 4 },
  actions: { flexDirection: "row", gap: 8, marginTop: 8 },
  action: {
    flex: 1,
    backgroundColor: c.card,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: "center",
  },
  actionText: { color: c.foreground, fontSize: 14, fontWeight: "600" },
  chips: { flexGrow: 0, marginTop: 10 },
  chip: {
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 8,
  },
  chipText: { color: c.foreground, fontSize: 13 },
  composer: { flexDirection: "row", gap: 8, marginTop: 10, marginBottom: 10 },
  input: {
    flex: 1,
    backgroundColor: c.card,
    color: c.foreground,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  sendButton: {
    backgroundColor: c.foreground,
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  sendText: { color: c.primaryForeground, fontWeight: "700" },
  rail: {
    position: "absolute",
    right: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  digestButton: {
    backgroundColor: c.card,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  digestText: { color: c.foreground, fontWeight: "600" },
  counter: { color: c.faintForeground, fontSize: 12 },
  backdrop: { flex: 1, backgroundColor: c.overlay },
  sheet: {
    backgroundColor: c.dialog,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    maxHeight: "70%",
  },
  sheetHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 16,
    borderBottomColor: c.border,
    borderBottomWidth: 1,
  },
  sheetTitle: { color: c.foreground, fontSize: 17, fontWeight: "700" },
  sheetDone: { color: c.statusWorking, fontSize: 16 },
  sheetBody: { padding: 16, gap: 10 },
  sheetLine: { color: c.foreground, fontSize: 15, lineHeight: 21 },
  sheetMuted: { color: c.mutedForeground, fontSize: 14 },
  swapRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  swapKind: { color: c.faintForeground, fontSize: 12, width: 64 },
  swapReal: { color: c.foreground, fontSize: 14 },
  swapArrow: { color: c.faintForeground },
  swapFake: { color: c.success, fontSize: 14 },
  digestGroup: { gap: 6, marginBottom: 12 },
  digestHeading: { fontSize: 14, fontWeight: "700" },
});
