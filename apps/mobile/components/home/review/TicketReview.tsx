import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/native";
import type { Ticket, TicketComment } from "@rakazo/contracts";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { useMobileTokens, useResolvedAppearance } from "../../../lib/native/native";
import { HomeButton, HomeText } from "../ui";
import { ReadableBox, ReviewNotice, ReviewTitle } from "./ReviewFrame";

/** The newest comments shown before the person asks for the rest. */
const SHOWN = 3;

/** A task that waits for the person: what it is and what was last said about it. */
export function TicketReview({
  ticket,
  comments,
  commentsFailed,
}: {
  ticket: Ticket;
  comments: readonly TicketComment[];
  commentsFailed: boolean;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const [all, setAll] = useState(false);
  const shown = all ? comments : comments.slice(-SHOWN);
  return (
    <View>
      <ReviewTitle>{ticket.title}</ReviewTitle>
      <HomeText variant="section" color={palette.warn} style={styles.state}>
        {ticket.status === "review"
          ? t`Ready for you to check`
          : ticket.status === "blocked"
            ? t`Stuck until you help`
            : t`Waiting for your answer in the chat`}
      </HomeText>
      {ticket.description?.trim() ? (
        <ReadableBox>
          <Words>{ticket.description}</Words>
        </ReadableBox>
      ) : null}
      {commentsFailed ? <ReviewNotice bad>{t`Could not load the comments`}</ReviewNotice> : null}
      {shown.length < comments.length ? (
        <HomeButton
          size="small"
          tone="quiet"
          label={t`Show earlier comments`}
          onPress={() => setAll(true)}
          style={styles.earlier}
        />
      ) : null}
      {shown.map((comment) => (
        <View key={comment.id} style={styles.comment}>
          <HomeText variant="section">{comment.authorName ?? t`Comment`}</HomeText>
          <Words>{comment.body}</Words>
        </View>
      ))}
    </View>
  );
}

function Words({ children }: { children: string }) {
  const tokens = useMobileTokens();
  const colorScheme = useResolvedAppearance();
  return (
    <ChatMarkdown palette={tokens} colorScheme={colorScheme}>
      {children}
    </ChatMarkdown>
  );
}

const styles = StyleSheet.create({
  state: { marginTop: -6, marginBottom: 12 },
  earlier: { alignSelf: "flex-start", marginBottom: 12 },
  comment: { gap: 4, marginBottom: 14 },
});
