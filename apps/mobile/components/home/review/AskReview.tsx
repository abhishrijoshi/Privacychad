import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/native";
import type { CardAnswer } from "@rakazo/contracts";
import type { AskBlock } from "@rakazo/core";
import {
  approvalMenuAnswers,
  askDetailIsMarkdown,
  isApprovalAskBlock,
  offersAllowAll,
  siteHost,
} from "@rakazo/core";
import { StyleSheet, TextInput, View } from "react-native";
import { plainAskTitle } from "../../../lib/cards/ask-title";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { askOptions } from "../../../lib/messages/message-presentation";
import { useMobileTokens, useResolvedAppearance } from "../../../lib/native/native";
import { secretDestinationLabel } from "../../../lib/vault/secret-destination";
import { AskActions } from "../../cards/AskActions";
import { ApprovalMenu } from "../../cards/AskTitle";
import { RoutineApprovalDetail } from "../../cards/routine-approval-detail";
import { EmailApprovalDetail } from "../../thread/email-approval-detail";
import { HomeText } from "../ui";
import { CODE_FONT, ReadableBox, ReviewNotice, ReviewTitle } from "./ReviewFrame";

/** Every other approval or question, answered with the same choices as in the chat. */
export function AskReview({
  block,
  reply,
  locked,
  onReply,
  onAnswer,
}: {
  block: AskBlock;
  /** What the person typed, for a question without choices. */
  reply: string;
  locked: boolean;
  onReply: (reply: string) => void;
  onAnswer: (answer: CardAnswer["answer"]) => Promise<void>;
}) {
  const { t } = useLingui();
  const approval = isApprovalAskBlock(block);
  const actions = approval ? (block.actions ?? []) : askOptions(block);
  return (
    <View>
      <View style={styles.title}>
        <View style={styles.grow}>
          <ReviewTitle>
            {block.emailEnvelope
              ? t`Send email?`
              : block.instructionUpdate
                ? t`Update instructions?`
                : plainAskTitle(block.text)}
          </ReviewTitle>
        </View>
        {approval && !block.instructionUpdate && approvalMenuAnswers(block).length ? (
          // The lasting answers, beside the title as in the chat.
          <View style={styles.menu}>
            <ApprovalMenu block={block} onAnswer={onAnswer} />
          </View>
        ) : null}
      </View>
      <Detail block={block} />
      {actions.length ? (
        <AskActions
          actions={actions}
          multiple={block.multiple}
          site={block.site}
          approval={approval}
          instructions={block.instructionUpdate?.after}
          routineUpdate={Boolean(block.routineUpdate)}
          emailEnvelope={Boolean(block.emailEnvelope)}
          allowAllBotId={offersAllowAll(block) ? block.approvalBotId : undefined}
          disabled={locked}
          onAnswer={onAnswer}
        />
      ) : (
        <ReplyInput
          label={t`Type your answer`}
          value={reply}
          editable={!locked}
          onChangeText={onReply}
        />
      )}
    </View>
  );
}

function Detail({ block }: { block: AskBlock }) {
  const palette = useHomePalette();
  const tokens = useMobileTokens();
  const colorScheme = useResolvedAppearance();
  if (block.routineUpdate)
    return (
      <ReadableBox>
        <RoutineApprovalDetail review={block.routineUpdate} />
      </ReadableBox>
    );
  if (block.emailEnvelope)
    return (
      <ReadableBox>
        <EmailApprovalDetail block={block} />
      </ReadableBox>
    );
  if (!block.detail) return null;
  const code =
    block.detailFormat === "code" || (!block.detailFormat && Boolean(block.approvalEffectId));
  return (
    <ReadableBox>
      {askDetailIsMarkdown(block) ? (
        <ChatMarkdown palette={tokens} colorScheme={colorScheme}>
          {block.detail}
        </ChatMarkdown>
      ) : (
        <HomeText selectable color={palette.ink} style={code ? styles.code : styles.text}>
          {block.detail}
        </HomeText>
      )}
    </ReadableBox>
  );
}

/** A password, login or code: what is needed and where it goes, never a place to type it. */
export function SecretReview({ block }: { block: AskBlock }) {
  const { t } = useLingui();
  const site = block.credential
    ? secretDestinationLabel(block.credential)
    : block.oneTimeCode
      ? siteHost(block.oneTimeCode.origin)
      : "";
  return (
    <View>
      <ReviewTitle>{plainAskTitle(block.text)}</ReviewTitle>
      {site ? (
        <ReadableBox>
          <HomeText selectable>{site}</HomeText>
        </ReadableBox>
      ) : null}
      <ReviewNotice>{t`Passwords and codes are only typed on the secure card in the chat.`}</ReviewNotice>
    </View>
  );
}

export function ReplyInput({
  label,
  ...props
}: {
  label: string;
  value: string;
  editable: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  onChangeText: (text: string) => void;
}) {
  const palette = useHomePalette();
  return (
    <ReadableBox>
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={palette.soft}
        multiline
        scrollEnabled={false}
        style={[styles.reply, { color: palette.ink }]}
        {...props}
      />
    </ReadableBox>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  title: { flexDirection: "row", alignItems: "flex-start" },
  menu: { width: 44, marginTop: 14, marginEnd: 12 },
  text: { fontWeight: "400", lineHeight: 23 },
  code: { fontFamily: CODE_FONT, fontSize: 14, lineHeight: 20, fontWeight: "400" },
  reply: { fontSize: 16, lineHeight: 22, minHeight: 66, padding: 0, textAlignVertical: "top" },
});
