import { useLingui } from "@lingui/react/macro";
import {
  allowAllLabel,
  allowAllRunning,
  allowAllStillAsks,
  allowAllStopLabel,
} from "@rakazo/i18n/allow-all";
import { StyleSheet, View } from "react-native";
import { useAllowAll } from "../../../lib/approvals/use-allow-all";
import { useHomePalette } from "../../../lib/home/use-home-look";
import { useStopAllowAll } from "../../approvals/allow-all";
import { NativeSymbol } from "../../native/native-symbol";
import { HomeButton, HomeCard, HomeText, useGlassEdge } from "../ui";

/** The same third answer as `AllowAllButton`, drawn for Review's own buttons. */
export function HomeAllowAllButton({
  busy,
  disabled,
  onPress,
}: {
  busy: boolean;
  disabled: boolean;
  onPress: (start: () => Promise<void>) => void;
}) {
  const palette = useHomePalette();
  const { loading, running, start } = useAllowAll();
  if (loading || running) return null;
  const note = allowAllStillAsks();
  return (
    <View>
      <HomeButton
        size="small"
        tone="quiet"
        label={allowAllLabel()}
        accessibilityHint={note}
        busy={busy}
        disabled={disabled}
        onPress={() => onPress(start)}
        style={styles.button}
      />
      <HomeText variant="small" color={palette.soft} style={styles.note}>
        {note}
      </HomeText>
    </View>
  );
}

/** On Today while "Allow all" runs: the time left and the way to end it. */
export function HomeAllowAllStrip() {
  const { t } = useLingui();
  const palette = useHomePalette();
  const edge = useGlassEdge();
  const { running, leftMs, stop } = useAllowAll();
  const stopping = useStopAllowAll(stop);
  if (!running) return null;
  return (
    <HomeCard style={[styles.strip, edge]}>
      <NativeSymbol
        ios="checkmark.shield"
        android="shield-checkmark-outline"
        size={18}
        color={palette.soft}
      />
      <HomeText variant="small" style={styles.words}>
        {allowAllRunning(leftMs)}
      </HomeText>
      <HomeButton
        size="small"
        tone="quiet"
        label={t`Stop`}
        accessibilityHint={allowAllStopLabel()}
        busy={stopping.pending}
        onPress={() => stopping.run()}
      />
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  button: { backgroundColor: "transparent" },
  note: { textAlign: "center" },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 12,
    paddingVertical: 6,
    paddingStart: 18,
    paddingEnd: 6,
  },
  words: { flex: 1 },
});
