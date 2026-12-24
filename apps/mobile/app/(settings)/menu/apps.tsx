import { useLingui } from "@lingui/react/macro";
import { SettingsGroup } from "../../../components/settings/settings-group";
import { SettingsLinkRow } from "../../../components/settings/settings-link-row";
import { SettingsScreen } from "../../../components/settings/settings-screen";
import { rpcQuery } from "../../../lib/query/query";
import { useScreenQuery } from "../../../lib/query/screen-query";

/** What the bots can reach: connected apps, chat apps, and saved logins. */
export default function AppsAndLogins() {
  const { t } = useLingui();
  // Messaging appears only on servers that have a chat app connected, as on web.
  const messagingEnabled = useScreenQuery(rpcQuery("messaging/status")).data?.enabled;

  return (
    <SettingsScreen>
      <SettingsGroup>
        <SettingsLinkRow
          title={t`Integrations`}
          href="/integrations"
          icon={{ ios: "puzzlepiece.extension", android: "extension-puzzle-outline" }}
        />
        {messagingEnabled ? (
          <SettingsLinkRow
            title={t`Messaging`}
            href="/messaging"
            icon={{ ios: "message", android: "chatbubble-outline" }}
          />
        ) : null}
        <SettingsLinkRow
          title={t`My details`}
          href="/menu/details"
          icon={{ ios: "person.text.rectangle", android: "id-card-outline" }}
        />
        <SettingsLinkRow
          title={t`Vault`}
          href="/vault"
          icon={{ ios: "key", android: "key-outline" }}
        />
      </SettingsGroup>
    </SettingsScreen>
  );
}
