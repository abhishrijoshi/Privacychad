import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { ComputerReleaseReason, OutgoingDraftValues } from "@rakazo/contracts";
import { TICKET_COMMENT_MAX_LENGTH } from "@rakazo/contracts";
import type { HomeTask } from "@rakazo/core";
import { isApprovalAskBlock, plainTextFromMarkdown } from "@rakazo/core";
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
import { HomeButton, HomeText } from "../ui";
import { AskReview, ReplyInput, SecretReview } from "./AskReview";
import { PayReview } from "./PayReview";
import { ReviewButtons, ReviewFrame, ReviewHeader, ReviewNotice, ReviewTitle } from "./ReviewFrame";
import { draftProblem, useReviewAnswer } from "./review-answer";
import { SendReview } from "./SendReview";
import { TicketReview } from "./TicketReview";
import { useTicketReview } from "./use-ticket-review";

/** Long enough to read the one line that says what happened. */
const CONFIRMED_MS = 2_200;
/** A longer amount stays above, where it has room, instead of being cut on the button. */
const AMOUNT_ON_BUTTON = 16;

/** On a phone, Review as a sheet. */
export function ReviewSheet({
  task,
  data,
  onClose,
}: {
  task: HomeTask;
  data: HomeData;
  onClose: () => void;
}) {
  return <Review key={reviewKey(task)} panel={false} task={task} data={data} onDone={onClose} />;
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
  return <Review key={reviewKey(task)} panel task={task} data={data} onDone={onDone} />;
}

/** Another card is another review: nothing typed or pressed for one carries over. */
const reviewKey = (task: HomeTask) => `${task.key}:${task.waitingMessageId ?? ""}`;

function Review({
  panel,
  task,
  data,
  onDone,
}: {
  panel: boolean;
  task: HomeTask;
  data: HomeData;
  onDone: () => void;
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
    onDone();
    void data.refresh();
  }
  useTimeout(finish, confirmed === null ? null : CONFIRMED_MS);

  const canOpenChat = Boolean(task.botId || task.groupId);
  function openChat() {
    if (!panel) onDone();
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
    <ReviewFrame
      panel={panel}
      onClose={onDone}
      footer={<View style={styles.footer}>{footer}</View>}
    >
      <ReviewHeader
        task={task}
        bot={data.bots.find((bot) => bot.id === task.botId)}
        place={place}
        onClose={onDone}
      />
      {body}
    </ReviewFrame>
  );

  const name = task.botName ?? t`Your agent`;
  function answeredText(value: string): string {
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
    error ? <ReviewNotice bad>{errorText(error, fallback)}</ReviewNotice> : null;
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
              busy: busy && answer.pending !== "deny",
              disabled: locked || problem !== null,
              onPress: () => answer.pressDraft(values),
            }}
          />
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
