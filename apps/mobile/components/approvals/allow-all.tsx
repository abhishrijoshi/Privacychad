import { useLingui } from "@lingui/react/macro";
import {
  allowAllLabel,
  allowAllRunning,
  allowAllStartFailed,
  allowAllStillAsks,
  allowAllStopFailed,
  allowAllStopLabel,
} from "@rakazo/i18n/allow-all";
import { typeScale } from "@rakazo/ui-tokens";
import type { ReactNode } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useAllowAll } from "../../lib/approvals/use-allow-all";
import { useMobileTokens } from "../../lib/native/native";
import { useSave } from "../../lib/query/query";
import { ACCOUNT_SETTINGS } from "../../lib/query/settings-target";
import { NativeActionButton } from "../native/native-action-button";
import { NativeSymbol } from "../native/native-symbol";
import { SettingsRow } from "../settings/settings-group";

function useSwitch(change: () => Promise<void>, failed: () => string) {
  const { t } = useLingui();
  return useSave({
    target: ACCOUNT_SETTINGS,
    save: change,
    onFailed: (error) => Alert.alert(t`Could not save`, errorText(error, failed())),
  });
}

export function useStopAllowAll(stop: () => Promise<void>) {
  return useSwitch(stop, allowAllStopFailed);
}

/**
 * The quiet third answer on a card that `offersAllowAll`: it turns "Allow all" on and then gives
 * the card's own Allow. Only a press on it does this, never a swipe or a notification.
 */
export function AllowAllButton({
  busy,
  disabled,
  onPress,
}: {
  busy: boolean;
  disabled: boolean;
  onPress: (start: () => Promise<void>) => void;
}) {
  const tokens = useMobileTokens();
  const { loading, running, start } = useAllowAll();
  if (loading || running) return null;
  const note = allowAllStillAsks();
  return (
    <View>
      <NativeActionButton
        label={allowAllLabel()}
        accessibilityLabel={`${allowAllLabel()}. ${note}`}
        prominence="quiet"
        fill
        busy={busy}
        disabled={disabled}
        onPress={() => onPress(start)}
        style={styles.target}
      />
      <Text style={[styles.note, { color: tokens.mutedForeground }]}>{note}</Text>
    </View>
  );
}

/** On a waiting approval in the chat, while "Allow all" runs. Nothing when it is off. */
export function AllowAllCardStatus() {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const { running, leftMs, stop } = useAllowAll();
  const stopping = useStopAllowAll(stop);
  if (!running) return null;
  return (
    <View style={styles.status}>
      <NativeSymbol
        ios="checkmark.shield"
        android="shield-checkmark-outline"
        size={15}
        color={tokens.mutedForeground}
      />
      <Text style={[styles.statusText, { color: tokens.mutedForeground }]}>
        {allowAllRunning(leftMs)}
      </Text>
      <NativeActionButton
        label={t`Stop`}
        accessibilityLabel={allowAllStopLabel()}
        prominence="secondary"
        fill={false}
        size="compact"
        busy={stopping.pending}
        onPress={() => stopping.run()}
        style={styles.target}
      />
    </View>
  );
}

/** Settings: start it, or see the time left and stop it. */
export function AllowAllSettingsRow({ leading }: { leading?: ReactNode }) {
  const { t } = useLingui();
  const { loading, running, leftMs, start, stop } = useAllowAll();
  const starting = useSwitch(start, allowAllStartFailed);
  const stopping = useStopAllowAll(stop);
  const pending = starting.pending || stopping.pending;
  return (
    <SettingsRow
      leading={leading}
      title={running ? allowAllRunning(leftMs) : allowAllLabel()}
      detail={allowAllStillAsks()}
      trailing={
        <NativeActionButton
          label={running ? t`Stop` : t`Start`}
          accessibilityLabel={running ? allowAllStopLabel() : t`Start allowing all for 8 hours`}
          prominence="secondary"
          fill={false}
          size="compact"
          busy={pending}
          disabled={loading}
          onPress={() => (running ? stopping.run() : starting.run())}
          style={styles.target}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  target: { minHeight: 44, minWidth: 56 },
  note: { ...typeScale.caption, textAlign: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
  statusText: { ...typeScale.caption, flex: 1 },
});
