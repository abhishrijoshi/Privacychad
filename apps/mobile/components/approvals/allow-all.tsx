import { useLingui } from "@lingui/react/macro";
import {
  allowAllLabel,
  allowAllNote,
  allowAllRunning,
  allowAllStartFailed,
  allowAllStopFailed,
  allowAllStopLabel,
} from "@rakazo/i18n/allow-all";
import { typeScale } from "@rakazo/ui-tokens";
import type { ReactNode } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useAllowAll, useAllowAllAgents } from "../../lib/approvals/use-allow-all";
import { useMobileTokens } from "../../lib/native/native";
import { useSave } from "../../lib/query/query";
import { ACCOUNT_SETTINGS } from "../../lib/query/settings-target";
import { NativeActionButton } from "../native/native-action-button";
import { NativeSymbol } from "../native/native-symbol";
import { SettingsRow, SettingsSwitch } from "../settings/settings-group";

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
 * The quiet third answer on a card that `offersAllowAll`: it turns "Allow all" on for the card's agent
 * and then gives the card's own Allow. Only a press on it does this, never a swipe or a notification.
 */
export function AllowAllButton({
  botId,
  busy,
  disabled,
  onPress,
}: {
  botId: string;
  busy: boolean;
  disabled: boolean;
  onPress: (start: () => Promise<void>) => void;
}) {
  const tokens = useMobileTokens();
  const { loading, running, start } = useAllowAll(botId);
  if (loading || running) return null;
  const note = allowAllNote();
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

/** On a waiting approval in the chat, while "Allow all" runs for its agent. Nothing when it is off. */
export function AllowAllCardStatus({ botId }: { botId: string | undefined }) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const { running, leftMs, stop } = useAllowAll(botId);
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

function RunningRow({
  botId,
  name,
  leading,
}: {
  botId: string;
  name: string;
  leading?: ReactNode;
}) {
  const { t } = useLingui();
  const { running, leftMs, stop } = useAllowAll(botId);
  const stopping = useStopAllowAll(stop);
  if (!running) return null;
  return (
    <SettingsRow
      leading={leading}
      title={name}
      detail={allowAllRunning(leftMs)}
      trailing={
        <NativeActionButton
          label={t`Stop`}
          accessibilityLabel={`${allowAllStopLabel()}: ${name}`}
          prominence="secondary"
          fill={false}
          size="compact"
          busy={stopping.pending}
          onPress={() => stopping.run()}
          style={styles.target}
        />
      }
    />
  );
}

/**
 * Settings: a row for each agent it runs for, so a group with nothing else goes away with them. It
 * starts on a card or in an agent's own settings.
 */
export function useAllowAllSettingsRows(leading?: ReactNode) {
  return useAllowAllAgents().map(({ botId, name }) => (
    <RunningRow key={botId} botId={botId} name={name} leading={leading} />
  ));
}

/** An agent's own settings: start it, or see the time left and stop it. */
export function AllowAllSwitch({ botId }: { botId: string }) {
  const { loading, running, leftMs, start, stop } = useAllowAll(botId);
  const starting = useSwitch(start, allowAllStartFailed);
  const stopping = useStopAllowAll(stop);
  return (
    <SettingsSwitch
      label={allowAllLabel()}
      detail={running ? allowAllRunning(leftMs) : allowAllNote()}
      value={running}
      disabled={loading || starting.pending || stopping.pending}
      onChange={(value) => (value ? starting.run() : stopping.run())}
    />
  );
}

const styles = StyleSheet.create({
  target: { minHeight: 44, minWidth: 56 },
  note: { ...typeScale.caption, textAlign: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
  statusText: { ...typeScale.caption, flex: 1 },
});
