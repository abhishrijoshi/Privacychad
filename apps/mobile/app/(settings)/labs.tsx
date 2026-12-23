import { useLingui } from "@lingui/react/macro";
import type { LabFeature } from "@rakazo/contracts";
import { parseLabs, withLab } from "@rakazo/contracts";
import { Alert } from "react-native";
import { SettingsGroup, SettingsSwitch } from "../../components/settings/settings-group";
import { SettingsScreen } from "../../components/settings/settings-screen";
import { errorText } from "../../lib/api/user-error";
import { accountRpcQuery, queryClient, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { ACCOUNT_SETTINGS } from "../../lib/query/settings-target";

export default function Labs() {
  const { t } = useLingui();
  const copy: Record<LabFeature, { title: string; detail: string }> = {
    mail: {
      title: t`Mail`,
      detail: t`Read, reply to, and approve your bots' email conversations`,
    },
    calendar: {
      title: t`Calendar`,
      detail: t`A unified calendar of dated records, routines, and meetings`,
    },
    board: {
      title: t`Tasks`,
      detail: t`A shared task list and kanban board your bots can work on`,
    },
    collections: {
      title: t`CRM`,
      detail: t`Track contacts, deals, projects, and custom lists your bots keep up to date`,
    },
    brief_updates: {
      title: t`Short texts`,
      detail: t`A bot setting to reply in a few short messages, like texting, with its working kept out of the chat`,
    },
    privacy_activity: {
      title: t`Privacy activity`,
      detail: t`A page in Settings on web and desktop showing what each model request hid from its provider`,
    },
    swipe_agents: {
      title: t`TikTok style agents`,
      detail: t`Swipe up and down through your agents, one full screen each, with what they did and what they hid`,
    },
    disposable_browser: {
      title: t`Disposable browser`,
      detail: t`Empties the computer's browser after each task: no cookies, history or sign-ins carry over. Sites ask you to sign in again every task.`,
    },
    recommendations: {
      title: t`Recommendations`,
      detail: t`For tasks a bot repeats in the browser, it may suggest connecting an app that does the same work with fewer steps. It always asks before connecting anything.`,
    },
    server_access: {
      title: t`Server access`,
      detail: t`Lets agents you choose run commands on your own server, outside the sandbox. Each agent stays off until you turn it on in its settings.`,
    },
    news: {
      title: t`Local news`,
      detail: t`Shows short headlines about a town you type on Today`,
    },
  };
  const meRead = accountRpcQuery("me");
  const me = useScreenQuery(meRead).data;
  const change = useSave({
    target: ACCOUNT_SETTINGS,
    save: async (
      input: { feature: LabFeature; enabled: boolean; optimistic: LabFeature[] },
      send,
    ) => {
      // The answer is the account as saved, so the switch keeps it if the read after it fails.
      queryClient.setQueryData(
        meRead.queryKey,
        await send("preferences/update", {
          labToggle: { feature: input.feature, enabled: input.enabled },
        }),
      );
    },
    stale: [meRead.queryKey],
    onFailed: (cause) => Alert.alert(t`Labs`, errorText(cause, t`Could not save`)),
  });
  // The switch shows the change being saved until the read after it is back.
  const labs = change.pending && change.input ? change.input.optimistic : me?.labs;
  const available = parseLabs(me?.labsAvailable);

  function toggle(feature: LabFeature, enabled: boolean) {
    if (labs) change.run({ feature, enabled, optimistic: withLab(labs, feature, enabled) });
  }

  /** What a person should know before turning a feature on; most need no warning. */
  const warnings: Partial<Record<LabFeature, { title: string; text: string }>> = {
    server_access: {
      title: t`Let agents use your server?`,
      text: t`Agents you choose can run commands on this server, outside the sandbox. They can read, change or delete anything the account that set this up can, including this app's data and passwords. A web page or file could trick an agent into doing harm. Only allow agents you trust, and keep backups.`,
    },
    news: {
      title: t`Show local news?`,
      text: t`The town you type is sent from this server to an outside news service, such as Google News. Your AI provider then sees the headlines to shorten them, which uses a little of your AI credit. Shortened headlines can be wrong, so open the story before relying on one.`,
    },
  };

  function choose(feature: LabFeature, enabled: boolean) {
    const warning = enabled ? warnings[feature] : undefined;
    if (!warning) {
      toggle(feature, enabled);
      return;
    }
    Alert.alert(warning.title, warning.text, [
      { text: t`Cancel`, style: "cancel" },
      { text: t`Turn on`, onPress: () => toggle(feature, true) },
    ]);
  }

  return (
    <SettingsScreen>
      {labs && available.length > 0 ? (
        <SettingsGroup>
          {available.map((feature) => (
            <SettingsSwitch
              key={feature}
              label={copy[feature].title}
              detail={copy[feature].detail}
              value={labs.includes(feature)}
              disabled={change.pending}
              onChange={(enabled) => choose(feature, enabled)}
            />
          ))}
        </SettingsGroup>
      ) : null}
    </SettingsScreen>
  );
}
