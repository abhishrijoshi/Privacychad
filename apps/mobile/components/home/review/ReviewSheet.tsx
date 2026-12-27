import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { CardAnswer, ComputerReleaseReason, OutgoingDraftValues } from "@rakazo/contracts";
import { TICKET_COMMENT_MAX_LENGTH } from "@rakazo/contracts";
import type { HomeTask } from "@rakazo/core";
import {
  homeReviewId,
  isApprovalAskBlock,
  nextHomeReview,
  offersAllowAll,
  plainTextFromMarkdown,
} from "@rakazo/core";
import { allowAllErrorText } from "@rakazo/i18n/allow-all";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, StyleSheet, View } from "react-native";
import { errorText } from "../../../lib/api/user-error";
import { useHomeNav } from "../../../lib/home/home-nav";
import type { HomeData } from "../../../lib/home/use-home-data";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { useWaitingAsk } from "../../../lib/home/use-waiting-ask";
import { useSave } from "../../../lib/query/query";
import { NativeSymbol } from "../../native/native-symbol";
import { HomeAllowAllButton } from "../approvals/HomeAllowAll";
import { HomeButton, HomeText } from "../ui";
import { AskReview, ReplyInput, SecretReview } from "./AskReview";
import { PayReview } from "./PayReview";
import {
  ReviewButtons,
  ReviewFrame,
  ReviewHeader,
  ReviewNotice,
  ReviewSheetFrame,
  ReviewTitle,
} from "./ReviewFrame";
import { draftProblem, useReviewAnswer } from "./review-answer";
import { SendReview } from "./SendReview";
import { TicketReview } from "./TicketReview";
import { useTicketReview } from "./use-ticket-review";

/** Long enough to read the one line that says what happened. */
const CONFIRMED_MS = 2_200;
/** A longer amount stays above, where it has room, instead of being cut on the button. */
const AMOUNT_ON_BUTTON = 16;

/** Long enough to read that there is nothing more, and for a last question to still arrive. */
const OVER_MS = 4_000;
/** Longer than a double tap, so one meant for the last question does not answer this one. */
const SETTLE_MS = 700;

/** On a phone, Review as a sheet. It stays open from one question to the next. */
export function ReviewSheet(props: { task: HomeTask; data: HomeData; onClose: () => void }) {
  return <ReviewQueue key={homeReviewId(props.task)} {...props} />;
}

function ReviewQueue({
  task: opened,
  data,
  onClose,
}: {
  task: HomeTask;
  data: HomeData;
  onClose: () => void;
}) {
  const [shown, setShown] = useState({ task: opened, settled: true });
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const { task } = shown;
  const id = homeReviewId(task);
  const next = answered.has(id) ? nextHomeReview(data.tasks, task, answered) : null;
  if (next && typeof next === "object") setShown({ task: next, settled: false });
  useTimeout(() => setShown({ task, settled: true }), shown.settled ? null : SETTLE_MS);
  useTimeout(onClose, next === "over" ? OVER_MS : null);
  return (
    <ReviewSheetFrame id={id} onClose={onClose}>
      {next === "working" || next === "over" ? (
        <BetweenReviews task={task} data={data} over={next === "over"} onClose={onClose} />
      ) : (
        <View key={id} pointerEvents={shown.settled ? "auto" : "none"}>
          <Review
            panel={false}
            task={task}
            data={data}
            onClose={onClose}
            onAnswered={() => setAnswered((current) => new Set(current).add(id))}
          />
        </View>
      )}
    </ReviewSheetFrame>
  );
}

/** An answer is given and its agent may ask again: the next question appears here. */
function BetweenReviews({
  task,
  data,
  over,
  onClose,
}: {
  task: HomeTask;
  data: HomeData;
  over: boolean;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const name = task.botName ?? t`Your agent`;
  return (
    <ReviewFrame
      panel={false}
      footer={
        <View style={styles.footer}>
          <ReviewButtons yes={{ label: t`Close`, onPress: onClose }} />
        </View>
      }
    >
      <ReviewHeader
        task={{ ...task, waitingMessageId: null }}
        bot={data.bots.find((bot) => bot.id === task.botId)}
        place={null}
        onClose={onClose}
      />
      <View style={styles.done}>
        {over ? null : <ActivityIndicator color={palette.soft} />}
        <HomeText variant="heading" accessibilityLiveRegion="polite" style={styles.centered}>
          {over ? t`Nothing else needs you right now.` : t`${name} is working on it`}
        </HomeText>
        {over ? null : (
          <HomeText variant="small" color={palette.soft} style={styles.centered}>
            {t`If it needs anything else, it asks right here.`}
          </HomeText>
        )}
      </View>
    </ReviewFrame>
  );
}

/** The same content without a sheet around it, for the side panel on a wide window. */
export function ReviewPanel({
  task,
  data,
  onDone,
}: {
  task: HomeTask;
  data: HomeData;
  onDone: () => void;
}) {
  return (
    <Review
      key={homeReviewId(task)}
      panel
      task={task}
      data={data}
      onClose={onDone}
      onAnswered={onDone}
    />
  );
}

/** Keyed by its question: nothing typed or pressed for one carries over to another. */
function Review({
  panel,
  task,
  data,
  onClose,
  onAnswered,
}: {
  panel: boolean;
  task: HomeTask;
  data: HomeData;
  onClose: () => void;
  onAnswered: () => void;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const nav = useHomeNav();
  const router = useRouter();
  const waiting = useWaitingAsk(task);
  const { block, review, takeover, outcome } = waiting;
  const answer = useReviewAnswer(waiting, (value) => confirm(answeredText(value)));
  const [edited, setEdited] = useState<OutgoingDraftValues | null>(null);
  const [reply, setReply] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const tickets = useTicketReview(task, task.waitingMessageId === null, (decision) =>
    confirm(
      decision.note === null
        ? t`Marked as done.`
        : t`Your note is saved. The task is back on the list.`,
    ),
  );
  const release = useSave({
    save: (reason: ComputerReleaseReason, send) =>
      send("computer/release", {
        botId: task.botId ?? "",
        ...(waiting.message?.runId ? { runId: waiting.message.runId } : {}),
        reason,
      }),
    onSaved: (_, reason) => confirm(reason === "done" ? t`Your agent can carry on.` : t`Skipped.`),
    closesScreen: true,
  });

  // Answered on another device while this is open: read the card again to say how it ended.
  const listed = data.tasks.needsYou.some((entry) => entry.key === task.key);
  const { refresh } = waiting;
  useEffect(() => {
    if (!listed) void refresh();
  }, [listed, refresh]);

  function confirm(text: string) {
    setConfirmed(text);
    AccessibilityInfo.announceForAccessibility(text);
  }
  function finish() {
    onAnswered();
    void data.refresh();
  }
  useTimeout(finish, confirmed === null ? null : CONFIRMED_MS);

  const canOpenChat = Boolean(task.botId || task.groupId);
  function openChat() {
    if (!panel) onClose();
    nav.openChat(task);
  }
  const chatLink = canOpenChat ? (
    <HomeButton
      size="small"
      tone="quiet"
      label={t`Open chat`}
      icon={{ ios: "bubble.left", android: "chatbubble-outline" }}
      onPress={openChat}
      style={styles.chat}
    />
  ) : null;
  const chatButton = canOpenChat ? { label: t`Open chat`, onPress: openChat } : undefined;

  const needsYou = data.tasks.needsYou;
  const index = needsYou.findIndex((entry) => entry.key === task.key);
  const place = index >= 0 && needsYou.length > 1 ? { index, total: needsYou.length } : null;
  const frame = (body: ReactNode, footer: ReactNode) => (
    <ReviewFrame panel={panel} footer={<View style={styles.footer}>{footer}</View>}>
      <ReviewHeader
        task={task}
        bot={data.bots.find((bot) => bot.id === task.botId)}
        place={place}
        onClose={onClose}
      />
      {body}
    </ReviewFrame>
  );

  const name = task.botName ?? t`Your agent`;
  function answeredText(value: CardAnswer["answer"]): string {
    const no = value === "deny" || value === "";
    if (review?.kind === "send")
      return review.channel === "post"
        ? no
          ? t`Not posted.`
          : t`Approved. ${name} will post it.`
        : no
          ? t`Not sent.`
          : t`Approved. ${name} will send it.`;
    if (review?.kind === "pay")
      return no ? t`Payment turned down.` : t`Approved. ${name} will finish the payment.`;
    if (no) return t`Turned down.`;
    return block && isApprovalAskBlock(block) ? t`Approved.` : t`Answer sent.`;
  }
  if (confirmed !== null)
    return frame(
      <View style={styles.done}>
        <View style={[styles.check, { backgroundColor: palette.strong }]}>
          <NativeSymbol ios="checkmark" android="checkmark" size={26} color={palette.onStrong} />
        </View>
        <HomeText variant="heading" style={styles.centered}>
          {confirmed}
        </HomeText>
      </View>,
      null,
    );

  const failure = (error: unknown, fallback: string) =>
    error ? <ReviewNotice bad>{allowAllErrorText(error, errorText, fallback)}</ReviewNotice> : null;
  const busy = answer.pending !== null;

  if (waiting.loading || tickets.loading)
    return frame(
      <View style={styles.loading}>
        <ActivityIndicator accessibilityLabel={t`Loading`} color={palette.soft} />
      </View>,
      chatLink,
    );
  const loadError = waiting.error ?? tickets.error;
  if (loadError)
    return frame(
      <>
        <ReviewTitle>{t`Could not load this`}</ReviewTitle>
        {failure(loadError, t`Try again.`)}
      </>,
      <ReviewButtons
        no={chatButton}
        yes={{
          label: t`Try again`,
          onPress: () => (task.waitingMessageId ? void waiting.refresh() : tickets.retry()),
        }}
      />,
    );

  if (block && review && !answer.refused) {
    const answerFailure = failure(
      answer.error,
      t`Could not send your answer. Nothing you typed is lost.`,
    );
    // A card whose run is gone cannot take an answer, only be read.
    const locked = busy || !waiting.message?.runId;
    if (review.kind === "secret")
      return frame(
        <>
          <SecretReview block={block} />
          {answerFailure}
        </>,
        <ReviewButtons
          no={{
            label: t`Dismiss`,
            busy,
            disabled: locked,
            onPress: () => answer.press("", { dismiss: true }),
          }}
          yes={chatButton}
        />,
      );
    if (review.kind === "send" && block.outgoingDraft) {
      const values = edited ?? block.outgoingDraft.values;
      const problem = draftProblem(values);
      const post = review.channel === "post";
      return frame(
        <>
          <SendReview
            block={{ ...block, outgoingDraft: block.outgoingDraft }}
            values={values}
            problem={problem}
            editing={edited !== null}
            locked={locked}
            onEdit={() => setEdited(values)}
            onChange={setEdited}
          />
          {answerFailure}
        </>,
        <>
          <ReviewButtons
            no={{
              label: post ? t`Don’t post` : t`Don’t send`,
              busy: answer.pending === "deny",
              disabled: locked,
              onPress: () => answer.press("deny"),
            }}
            yes={{
              label: post ? t`Post it` : t`Send it`,
              busy: busy && answer.pending !== "deny" && !answer.allowingAll,
              disabled: locked || problem !== null,
              onPress: () => answer.pressDraft(values),
            }}
          />
          {offersAllowAll(block) ? (
            <HomeAllowAllButton
              botId={block.approvalBotId}
              busy={answer.allowingAll}
              disabled={locked || problem !== null}
              onPress={(start) => answer.pressDraft(values, start)}
            />
          ) : null}
          {chatLink}
        </>,
      );
    }
    if (review.kind === "pay") {
      const total = review.total;
      return frame(
        <>
          <PayReview block={block} payment={review} />
          {answerFailure}
        </>,
        <>
          <ReviewButtons
            no={{
              label: t`Don’t pay`,
              busy: answer.pending === "deny",
              disabled: locked,
              onPress: () => answer.press("deny"),
            }}
            yes={{
              label: total && total.length <= AMOUNT_ON_BUTTON ? t`Pay ${total}` : t`Pay`,
              busy: answer.pending === "allow",
              disabled: locked,
              onPress: () => answer.press("allow"),
            }}
          />
          {chatLink}
        </>,
      );
    }
    const typed = !block.actions?.length;
    return frame(
      <>
        <AskReview
          block={block}
          reply={reply}
          locked={locked}
          onReply={setReply}
          onAnswer={answer.answer}
        />
        {answerFailure}
      </>,
      <>
        {typed ? (
          <ReviewButtons
            yes={{
              label: t`Send answer`,
              busy,
              disabled: locked || !reply.trim(),
              onPress: () => answer.press(reply.trim()),
            }}
          />
        ) : null}
        {chatLink}
      </>,
    );
  }

  if (takeover !== null) {
    const { botId, botName } = task;
    return frame(
      <>
        <ReviewTitle>{t`Help on the agent's screen`}</ReviewTitle>
        <HomeText style={styles.plain}>{plainTextFromMarkdown(takeover)}</HomeText>
        {botId ? (
          <HomeButton
            label={t`Open the screen`}
            icon={{ ios: "laptopcomputer", android: "laptop-outline" }}
            disabled={release.pending}
            onPress={() =>
              router.push({
                pathname: "/computer",
                params: { botId, ...(botName ? { name: botName } : {}) },
              })
            }
            style={styles.screen}
          />
        ) : null}
        {failure(release.error, t`Could not continue`)}
      </>,
      <>
        <ReviewButtons
          no={{
            label: t`Skip`,
            busy: release.pending && release.input === "skipped",
            disabled: release.pending || !botId,
            onPress: () => release.run("skipped"),
          }}
          yes={{
            label: t`I’m done`,
            busy: release.pending && release.input === "done",
            disabled: release.pending || !botId,
            onPress: () => release.run("done"),
          }}
        />
        {chatLink}
      </>,
    );
  }

  const { ticket, decide } = tickets;
  if (ticket) {
    const decides = ticket.status === "review" || ticket.status === "blocked";
    return frame(
      <>
        <TicketReview
          ticket={ticket}
          comments={tickets.comments}
          commentsFailed={Boolean(tickets.commentsError)}
        />
        {decides && note !== null ? (
          <ReplyInput
            label={t`What should change?`}
            value={note}
            editable={!decide.pending}
            autoFocus
            maxLength={TICKET_COMMENT_MAX_LENGTH}
            onChangeText={setNote}
          />
        ) : null}
        {failure(decide.error, t`Could not save this. Nothing you typed is lost.`)}
      </>,
      decides ? (
        <>
          {note === null ? (
            <ReviewButtons
              no={{ label: t`Send it back`, disabled: decide.pending, onPress: () => setNote("") }}
              yes={{
                label: t`Mark as done`,
                busy: decide.pending,
                onPress: () => decide.run({ note: null }),
              }}
            />
          ) : (
            <ReviewButtons
              no={{ label: t`Cancel`, disabled: decide.pending, onPress: () => setNote(null) }}
              yes={{
                label: t`Send it back`,
                busy: decide.pending,
                disabled: !note.trim(),
                onPress: () => decide.run({ note: note.trim() }),
              }}
            />
          )}
          {chatLink}
        </>
      ) : (
        <ReviewButtons yes={chatButton} />
      ),
    );
  }

  // The card stopped waiting, or this person's app cannot see it.
  const settled =
    outcome === "expired"
      ? t`This ran out of time, so it was not done.`
      : outcome === "approved"
        ? t`This was already approved.`
        : outcome === "denied" || outcome === "dismissed"
          ? t`This was already turned down.`
          : outcome === "answered"
            ? t`This was already answered.`
            : answer.refused || !waiting.message
              ? t`Open the chat to answer this.`
              : t`This no longer needs you.`;
  return frame(
    <View style={styles.settled}>
      <HomeText variant="heading" accessibilityLiveRegion="polite">
        {settled}
      </HomeText>
    </View>,
    <ReviewButtons no={chatButton} yes={{ label: t`Close`, onPress: finish }} />,
  );
}

const styles = StyleSheet.create({
  footer: { gap: 8, paddingTop: 4 },
  chat: { alignSelf: "center", backgroundColor: "transparent" },
  loading: { minHeight: 180, alignItems: "center", justifyContent: "center" },
  done: { minHeight: 200, alignItems: "center", justifyContent: "center", gap: 14 },
  check: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  centered: { textAlign: "center" },
  settled: { paddingVertical: 28 },
  plain: { fontWeight: "400", lineHeight: 23 },
  screen: { marginTop: 18, marginBottom: 8 },
});
