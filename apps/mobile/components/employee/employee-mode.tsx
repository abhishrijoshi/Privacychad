import { useLingui } from "@lingui/react/macro";
import { EMPLOYEE_GOAL_MAX_LENGTH } from "@rakazo/contracts";
import {
  employeeAcceptLabel,
  employeeGoalExample,
  employeeGoalLabel,
  employeeModeLabel,
  employeeModeNote,
  employeeNonstopLabel,
  employeeNonstopNote,
  employeeRisks,
  employeeSaveFailed,
  employeeStatus,
  employeeStillAsks,
  employeeWarningTitle,
} from "@rakazo/i18n/employee";
import { fontWeight, typeScale } from "@rakazo/ui-tokens";
import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { errorText } from "../../lib/api/user-error";
import { mobileTokens } from "../../lib/appearance/appearance";
import { useSheetPadding } from "../../lib/layout/side-insets";
import { useThemedStyles } from "../../lib/native/native";
import { rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { AllowAllSwitch } from "../approvals/allow-all";
import { NativeActionButton } from "../native/native-action-button";
import { SheetBar, SheetBarClose } from "../native/sheet-bar";
import { SettingsRow, SettingsSwitch } from "../settings/settings-group";
import { EmployeeWork } from "./employee-work";

/** What only an agent's own owner may let it do by itself. */
export function OwnerModes({
  bot,
  me,
  serverAccess,
}: {
  bot: { id: string; ownerId?: string };
  me: { userId: string } | null | undefined;
  serverAccess: boolean;
}) {
  if (!me || bot.ownerId !== me.userId) return null;
  return (
    <>
      <EmployeeMode botId={bot.id} serverAccess={serverAccess} />
      <AllowAllSwitch botId={bot.id} />
    </>
  );
}

/** The agent's own owner gives it a goal to work on by itself, or pauses and ends that. */
function EmployeeMode({ botId, serverAccess }: { botId: string; serverAccess: boolean }) {
  const { t } = useLingui();
  const query = rpcQuery("employment/get", { botId });
  const read = useScreenQuery(query);
  const [editing, setEditing] = useState(false);
  const stale = [query.queryKey];
  const onFailed = (error: Error) =>
    Alert.alert(t`Could not save`, errorText(error, employeeSaveFailed()));
  const stop = useSave<void>({
    save: (_, send) => send("employment/stop", { botId }),
    stale,
    onFailed,
  });
  const pause = useSave({
    save: (paused: boolean, send) => send("employment/setPaused", { botId, paused }),
    stale,
    onFailed,
  });
  const pace = useSave({
    save: (nonstop: boolean, send) => send("employment/setNonstop", { botId, nonstop }),
    stale,
    onFailed,
  });
  // A server from before Employee mode, or a read that failed: nothing to turn on.
  if (read.isError && !read.data) return null;
  const on = read.data ?? null;
  const paused = on?.state === "paused" || on?.state === "failed";
  return (
    <>
      <SettingsSwitch
        label={employeeModeLabel()}
        detail={on ? employeeStatus(on) : employeeModeNote()}
        value={on !== null}
        disabled={read.isPending || stop.pending}
        onChange={(value) => (value ? setEditing(true) : stop.run())}
      />
      {on ? (
        <>
          <SettingsRow
            title={t`Edit goal`}
            detail={on.goal}
            chevron="right"
            onPress={() => setEditing(true)}
          />
          <SettingsRow
            title={paused ? t`Resume` : t`Pause`}
            tinted
            disabled={pause.pending}
            onPress={() => pause.run(!paused)}
          />
          <SettingsSwitch
            label={employeeNonstopLabel()}
            detail={employeeNonstopNote()}
            value={on.nonstop}
            disabled={pace.pending}
            onChange={(nonstop) => pace.run(nonstop)}
          />
          <EmployeeWork on={on} />
        </>
      ) : null}
      {editing ? (
        <GoalSheet
          botId={botId}
          goal={on?.goal ?? null}
          serverAccess={serverAccess}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </>
  );
}

/** The goal, and when it is not on yet, the warning its person accepts first. */
function GoalSheet({
  botId,
  goal: saved,
  serverAccess,
  onClose,
}: {
  botId: string;
  goal: string | null;
  serverAccess: boolean;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  const sheetPadding = useSheetPadding();
  const starting = saved === null;
  const approvals = useScreenQuery(rpcQuery("autoReview/get", {}), { enabled: starting });
  const [goal, setGoal] = useState(saved ?? "");
  const [nonstop, setNonstop] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const save = useSave({
    save: (next: string, send) =>
      starting
        ? send("employment/start", { botId, goal: next, nonstop, acceptedRisks: true })
        : send("employment/setGoal", { botId, goal: next }),
    stale: [rpcQuery("employment/get", { botId }).queryKey],
    onSaved: onClose,
    onFailed: (error) => Alert.alert(t`Could not save`, errorText(error, employeeSaveFailed())),
  });
  const close = () => {
    if (!save.pending) onClose();
  };
  const title = starting ? employeeWarningTitle() : t`Edit goal`;
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <KeyboardAvoidingView
        accessibilityViewIsModal
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[styles.sheet, sheetPadding]}
      >
        <SheetBar
          leading={<SheetBarClose label={t`Cancel`} disabled={save.pending} onPress={close} />}
        />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          <Text style={styles.label}>{employeeGoalLabel()}</Text>
          <TextInput
            accessibilityLabel={employeeGoalLabel()}
            multiline
            autoFocus={!starting}
            maxLength={EMPLOYEE_GOAL_MAX_LENGTH}
            placeholder={employeeGoalExample()}
            placeholderTextColor={mobileTokens().mutedForeground}
            value={goal}
            editable={!save.pending}
            onChangeText={setGoal}
            style={styles.input}
          />
          {starting ? (
            <>
              <View style={styles.accept}>
                <SettingsSwitch
                  label={employeeNonstopLabel()}
                  detail={employeeNonstopNote()}
                  value={nonstop}
                  disabled={save.pending}
                  onChange={setNonstop}
                />
              </View>
              {employeeRisks({ serverAccess, neverAsk: approvals.data?.mode === "never" }).map(
                (risk) => (
                  <Text key={risk.id} style={styles.text}>
                    <Text style={styles.strong}>{risk.title}</Text> {risk.text}
                  </Text>
                ),
              )}
              <Text style={styles.text}>{employeeStillAsks()}</Text>
              <View style={styles.accept}>
                <SettingsSwitch
                  label={employeeAcceptLabel()}
                  value={accepted}
                  disabled={save.pending}
                  onChange={setAccepted}
                />
              </View>
            </>
          ) : null}
          <NativeActionButton
            label={starting ? t`Turn on` : t`Save`}
            busy={save.pending}
            disabled={!goal.trim() || (starting && !accepted)}
            onPress={() => save.run(goal.trim())}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles() {
  const tokens = mobileTokens();
  return StyleSheet.create({
    sheet: { flex: 1, backgroundColor: tokens.background },
    content: { paddingHorizontal: 20, paddingBottom: 40, gap: 14 },
    title: { color: tokens.foreground, ...typeScale.title },
    label: { color: tokens.mutedForeground, ...typeScale.caption },
    input: {
      ...typeScale.body,
      minHeight: 96,
      padding: 12,
      borderRadius: 12,
      textAlignVertical: "top",
      color: tokens.foreground,
      backgroundColor: tokens.card,
    },
    text: { color: tokens.foreground, ...typeScale.body },
    strong: { fontWeight: fontWeight.semibold },
    accept: { borderRadius: 12, overflow: "hidden", backgroundColor: tokens.card },
  });
}
