import { useLingui } from "@lingui/react/macro";
import type { OutgoingDraftValues } from "@rakazo/contracts";
import { outgoingDraftPresentation } from "@rakazo/contracts";
import type { AskBlock } from "@rakazo/core";
import type { TextInputProps } from "react-native";
import { Platform, StyleSheet, TextInput, View } from "react-native";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { openExternalUrl } from "../../../lib/platform/open-url";
import { NativeSymbol } from "../../native/native-symbol";
import { HomeButton, HomeText } from "../ui";
import { ReadableBox, ReviewField, ReviewNotice, ReviewTitle } from "./ReviewFrame";
import type { DraftProblem } from "./review-answer";

/** A message that waits to be sent: what it is, who gets it, and every word of it. */
export function SendReview({
  block,
  values,
  problem,
  editing,
  locked,
  onEdit,
  onChange,
}: {
  block: AskBlock & { outgoingDraft: NonNullable<AskBlock["outgoingDraft"]> };
  values: OutgoingDraftValues;
  problem: DraftProblem | null;
  editing: boolean;
  /** An answer is on its way, so the words can no longer change. */
  locked: boolean;
  onEdit: () => void;
  onChange: (values: OutgoingDraftValues) => void;
}) {
  const { t } = useLingui();
  const palette = useHomePalette();
  const { source, replyLink } = block.outgoingDraft;
  const { isPost, isReply } = outgoingDraftPresentation(
    block,
    block.outgoingDraft.values,
    values,
    true,
  );
  const link = isPost ? replyLink : undefined;
  return (
    <View>
      <ReviewTitle>
        {isReply
          ? t`Post this reply?`
          : isPost
            ? t`Post this?`
            : values.kind === "email"
              ? t`Send this email?`
              : t`Send this message?`}
      </ReviewTitle>
      {isPost ? (
        <View style={[styles.publicNote, { backgroundColor: palette.warnFill }]}>
          <NativeSymbol ios="globe" android="globe-outline" size={20} color={palette.warn} />
          <HomeText variant="section" color={palette.warn} style={styles.grow}>
            {t`Public. Anyone can see it.`}
          </HomeText>
        </View>
      ) : null}
      {values.kind !== "post" ? (
        <ReviewField label={t({ message: "To", context: "recipient" })}>
          {editing ? (
            <Field
              label={t({ message: "To", context: "recipient" })}
              value={values.to}
              editable={!locked}
              keyboardType={values.kind === "email" ? "email-address" : "default"}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={(to) => onChange({ ...values, to })}
            />
          ) : (
            <HomeText selectable>{values.to}</HomeText>
          )}
        </ReviewField>
      ) : null}
      {values.kind === "email" && (editing || values.subject) ? (
        <ReviewField label={t`Subject`}>
          {editing ? (
            <Field
              label={t`Subject`}
              value={values.subject}
              editable={!locked}
              onChangeText={(subject) => onChange({ ...values, subject })}
            />
          ) : (
            <HomeText selectable>{values.subject}</HomeText>
          )}
        </ReviewField>
      ) : null}
      <ReviewField label={t`With`}>
        <HomeText>{source}</HomeText>
      </ReviewField>
      {link ? (
        <HomeButton
          size="small"
          tone="quiet"
          label={t`View post`}
          icon={{ ios: "arrow.up.right", android: "open-outline" }}
          onPress={() => void openExternalUrl(link)}
          style={styles.edit}
        />
      ) : null}
      <View style={styles.message}>
        <ReadableBox>
          {editing ? (
            <TextInput
              accessibilityLabel={t`Message`}
              placeholder={t`Message`}
              placeholderTextColor={palette.soft}
              value={values.body}
              editable={!locked}
              multiline
              scrollEnabled={false}
              onChangeText={(body) => onChange({ ...values, body })}
              style={[styles.letter, styles.letterInput, { color: palette.ink }]}
            />
          ) : (
            <HomeText selectable style={styles.letter}>
              {values.body || t`No message text`}
            </HomeText>
          )}
        </ReadableBox>
      </View>
      {block.detail ? <ReviewNotice>{block.detail}</ReviewNotice> : null}
      {problem ? (
        <ReviewNotice bad>
          {problem === "recipient"
            ? t`Add who it goes to.`
            : problem === "address"
              ? t`Check the address it goes to.`
              : t`Write something to send.`}
        </ReviewNotice>
      ) : null}
      {editing ? null : (
        <HomeButton
          size="small"
          tone="quiet"
          label={t`Edit`}
          icon={{ ios: "pencil", android: "pencil" }}
          disabled={locked}
          onPress={onEdit}
          style={styles.edit}
        />
      )}
    </View>
  );
}

function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  const palette = useHomePalette();
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={palette.soft}
      style={[styles.input, { color: palette.ink, borderBottomColor: palette.line }, style]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  publicNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
  },
  input: {
    fontSize: 16,
    fontWeight: "500",
    minHeight: 44,
    paddingHorizontal: 0,
    paddingVertical: 8,
    marginTop: -11,
    borderBottomWidth: 1,
  },
  message: { marginTop: 10 },
  letter: {
    fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
    fontSize: 17,
    lineHeight: 25,
    fontWeight: "400",
  },
  letterInput: { minHeight: 100, padding: 0, textAlignVertical: "top" },
  edit: { alignSelf: "flex-start", marginBottom: 8 },
});
