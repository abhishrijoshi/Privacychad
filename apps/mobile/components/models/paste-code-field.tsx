import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { StyleProp, TextStyle } from "react-native";
import { TextInput } from "react-native";
import { native } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";

/** The box for a sign-in page's code and its Submit button, which waits while the code is
 *  exchanged so the person sees the press took and does not paste it again. */
export function PasteCodeField({
  host,
  code,
  onChangeCode,
  submitting,
  onSubmit,
  inputStyle,
}: {
  host: string;
  code: string;
  onChangeCode: (code: string) => void;
  submitting: boolean;
  onSubmit: () => void;
  inputStyle: StyleProp<TextStyle>;
}) {
  const { t } = useLingui();
  return (
    <>
      <TextInput
        accessibilityLabel={t`Code from ${ph({ host })}`}
        placeholder={t`Paste code`}
        placeholderTextColor={native.tertiaryLabel}
        value={code}
        onChangeText={onChangeCode}
        editable={!submitting}
        autoCapitalize="none"
        autoCorrect={false}
        style={inputStyle}
      />
      <NativeActionButton
        disabled={!code.trim()}
        busy={submitting}
        fill
        label={submitting ? t`Connecting…` : t`Submit`}
        onPress={onSubmit}
        prominence="secondary"
        style={{ marginTop: 12 }}
      />
    </>
  );
}
