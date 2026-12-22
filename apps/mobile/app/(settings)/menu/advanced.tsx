import { useLingui } from "@lingui/react/macro";
import { useRouter } from "expo-router";
import { useSyncExternalStore } from "react";
import { BOT_TEMPLATES_SYMBOL } from "../../../components/bots/bot-template-icon";
import { useAccountSwitching } from "../../../components/inbox/account-switching";
import { OrganizationRowMenu } from "../../../components/inbox/organization-menu";
import { ServerRowMenu } from "../../../components/inbox/server-menu";
import { SettingsGroup, SettingsRow } from "../../../components/settings/settings-group";
import { SettingsLinkRow, SettingsRowIcon } from "../../../components/settings/settings-link-row";
import { SettingsScreen } from "../../../components/settings/settings-screen";
import { currentApiBase } from "../../../lib/api/api";
import { displaySavedServer } from "../../../lib/api/endpoint";
import { savedServers } from "../../../lib/api/saved-servers";
import { showsServerRow } from "../../../lib/api/server-menu";
import { currentSessionAccount, subscribeParkedAccounts } from "../../../lib/api/server-sessions";
import { appUsageSupported } from "../../../lib/devices/app-usage";
import { openFromSettingsSheet } from "../../../lib/settings/settings-sheet";
import { activeOrganization, useOrganizations } from "../../../lib/spaces/organizations";

/** The technical pages, which most people never need. */
export default function Advanced() {
  const { t } = useLingui();
  const router = useRouter();
  const current = currentApiBase();
  const servers = savedServers();
  const signedIn = useSyncExternalStore(subscribeParkedAccounts, () =>
    currentSessionAccount(current),
  );
  const accountSwitching = useAccountSwitching(current, signedIn, () => router.dismissTo("/"));
  const organizations = useOrganizations().data;
  return (
    <SettingsScreen>
      <SettingsGroup>
        <SettingsLinkRow
          title={t`AI models`}
          href="/models"
          icon={{ ios: "cpu", android: "hardware-chip-outline" }}
        />
        <SettingsLinkRow
          title={t`Skills`}
          href="/skills"
          icon={{ ios: "scroll", android: "document-text-outline" }}
        />
        <SettingsLinkRow
          title={t`Bot templates`}
          href="/bot-templates"
          icon={BOT_TEMPLATES_SYMBOL}
        />
      </SettingsGroup>
      <SettingsGroup>
        <SettingsLinkRow
          title={t`Computers`}
          href="/computers"
          icon={{ ios: "desktopcomputer", android: "desktop-outline" }}
        />
        {appUsageSupported ? (
          <SettingsLinkRow
            title={t`This phone`}
            href="/this-phone"
            icon={{ ios: "iphone", android: "phone-portrait-outline" }}
          />
        ) : null}
        <SettingsLinkRow
          title={t`Network access`}
          href="/network-access"
          icon={{ ios: "globe", android: "globe-outline" }}
        />
      </SettingsGroup>
      <SettingsGroup>
        {organizations ? (
          <OrganizationRowMenu
            key="organization"
            list={organizations}
            onCreate={() => openFromSettingsSheet(router, "/new-organization")}
            onSettings={() => router.push("/organization")}
          >
            <SettingsRow
              accessible
              accessibilityRole="button"
              accessibilityLabel={t`Organization`}
              accessibilityValue={{ text: activeOrganization(organizations)?.name }}
              chevron="down"
              leading={<SettingsRowIcon ios="building.2" android="business-outline" />}
              title={t`Organization`}
              value={activeOrganization(organizations)?.name}
            />
          </OrganizationRowMenu>
        ) : null}
        <SettingsLinkRow
          title={t`Spaces`}
          href="/spaces"
          icon={{ ios: "square.stack", android: "layers-outline" }}
        />
        {showsServerRow(current, servers) ? (
          <ServerRowMenu
            key="server"
            current={current}
            servers={servers}
            switchLock={accountSwitching}
            onAddServer={() =>
              openFromSettingsSheet(router, { pathname: "/server", params: { mode: "add" } })
            }
            onSwitched={() => router.dismissTo("/")}
          >
            <SettingsRow
              accessible
              accessibilityRole="button"
              accessibilityLabel={t`Server`}
              accessibilityValue={{ text: displaySavedServer(current) }}
              chevron="down"
              dimmed={accountSwitching.switching}
              leading={<SettingsRowIcon ios="server.rack" android="server-outline" />}
              title={t`Server`}
              value={displaySavedServer(current)}
            />
          </ServerRowMenu>
        ) : null}
      </SettingsGroup>
    </SettingsScreen>
  );
}
