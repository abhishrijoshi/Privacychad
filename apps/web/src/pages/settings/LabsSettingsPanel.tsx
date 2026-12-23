import { Trans, useLingui } from "@lingui/react/macro";
import type { LabFeature } from "@rakazo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@rakazo/ui-web";
import { useState } from "react";
import { SettingsGroup, SettingsSwitchRow } from "../../components/settings/SettingsRows";
import { useSave } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";

export function LabsSettingsPanel({
  labs,
  available,
  onLabToggle,
}: {
  labs: readonly LabFeature[];
  available: readonly LabFeature[];
  /** Toggles one feature; rejects after rolling back. */
  onLabToggle: (feature: LabFeature, enabled: boolean, client: RpcClient) => Promise<void>;
}) {
  const { t } = useLingui();
  const save = useSave({
    save: (next: { feature: LabFeature; enabled: boolean }, client) =>
      onLabToggle(next.feature, next.enabled, client),
    failed: t`Couldn't update Labs`,
  });
  const copy = useLabCopy();
  const warnings = useLabWarnings();
  const [confirming, setConfirming] = useState<LabFeature | null>(null);
  // Kept while the dialog closes, so it does not empty first.
  const [warned, setWarned] = useState<LabFeature | null>(null);
  const warning = warned ? warnings[warned] : undefined;
  const ask = (feature: LabFeature) => {
    setWarned(feature);
    setConfirming(feature);
  };
  return (
    <>
      <SettingsGroup data-testid="settings-labs">
        {available.map((feature) => (
          <SettingsSwitchRow
            key={feature}
            label={copy[feature].title}
            description={copy[feature].description}
            data-testid={`lab-${feature}-toggle`}
            checked={labs.includes(feature)}
            disabled={save.pending}
            onCheckedChange={(checked) =>
              checked && warnings[feature] ? ask(feature) : save.run({ feature, enabled: checked })
            }
          />
        ))}
      </SettingsGroup>
      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      >
        <AlertDialogContent data-testid="lab-warning">
          <AlertDialogHeader>
            <AlertDialogTitle>{warning?.title}</AlertDialogTitle>
            <AlertDialogDescription>{warning?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              <Trans>Cancel</Trans>
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirming) save.run({ feature: confirming, enabled: true });
                setConfirming(null);
              }}
            >
              <Trans>Turn on</Trans>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** What a person should know before turning a feature on; most need no warning. */
function useLabWarnings(): Partial<Record<LabFeature, { title: string; text: string }>> {
  const { t } = useLingui();
  return {
    server_access: {
      title: t`Let agents use your server?`,
      text: t`Agents you choose can run commands on this server, outside the sandbox. They can read, change or delete anything the account that set this up can, including this app's data and passwords. A web page or file could trick an agent into doing harm. Only allow agents you trust, and keep backups.`,
    },
    news: {
      title: t`Show local news?`,
      text: t`The town you type is sent from this server to an outside news service, such as Google News. Your AI provider then sees the headlines to shorten them, which uses a little of your AI credit. Shortened headlines can be wrong, so open the story before relying on one.`,
    },
  };
}

export function useLabCopy() {
  const { t } = useLingui();
  const copy: Record<LabFeature, { title: string; description: string }> = {
    mail: {
      title: t`Mail`,
      description: t`Read, reply to, and approve your bots' email conversations`,
    },
    calendar: {
      title: t`Calendar`,
      description: t`A unified calendar of dated records, routines, and meetings`,
    },
    board: {
      title: t`Tasks`,
      description: t`A shared task list and kanban board your bots can work on`,
    },
    collections: {
      title: t`CRM`,
      description: t`Track contacts, deals, projects, and custom lists your bots keep up to date`,
    },
    brief_updates: {
      title: t`Short texts`,
      description: t`A bot setting to reply in a few short messages, like texting, with its working kept out of the chat`,
    },
    privacy_activity: {
      title: t`Privacy activity`,
      description: t`A Settings page showing what each model request hid from its provider`,
    },
    swipe_agents: {
      title: t`TikTok style agents`,
      description: t`On the phone app, swipe up and down through your agents, one full screen each`,
    },
    disposable_browser: {
      title: t`Disposable browser`,
      description: t`Empties the computer's browser after each task: no cookies, history or sign-ins carry over. Sites ask you to sign in again every task.`,
    },
    recommendations: {
      title: t`Recommendations`,
      description: t`For tasks a bot repeats in the browser, it may suggest connecting an app that does the same work with fewer steps. It always asks before connecting anything.`,
    },
    server_access: {
      title: t`Server access`,
      description: t`Lets agents you choose run commands on your own server, outside the sandbox. Each agent stays off until you turn it on in its settings.`,
    },
    news: {
      title: t`Local news`,
      description: t`Shows short headlines about a town you type on Today`,
    },
  };

  return copy;
}
