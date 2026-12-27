import { MenuView } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import type { AccountChatPreferencesPatch } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";
import { Alert } from "react-native";
import { useAllowAllSettingsRows } from "../../../components/approvals/allow-all";
import {
  ApprovalModeRow,
  ApprovalRulesRow,
} from "../../../components/settings/approval-settings-rows";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitch,
} from "../../../components/settings/settings-group";
import { SettingsRowIcon } from "../../../components/settings/settings-link-row";
import { SettingsScreen } from "../../../components/settings/settings-screen";
import { errorText } from "../../../lib/api/user-error";
import { useResolvedAppearance } from "../../../lib/native/native";
import {
  getCachedRemoteImagesEnabled,
  setRemoteImagesPreference,
  subscribeRemoteImages,
} from "../../../lib/preferences/remote-images-preference";
import { accountRpcQuery, queryClient, useSave } from "../../../lib/query/query";
import { useScreenQuery } from "../../../lib/query/screen-query";
import { ACCOUNT_SETTINGS } from "../../../lib/query/settings-target";
import { useApprovalSettings } from "../../../lib/settings/approval-settings";
import {
  loadTrustedLinkSites,
  removeTrustedLinkSite,
  useTrustedLinkSites,
} from "../../../lib/settings/trusted-link-sites";

/** When bots ask first, what a reply may load or open, and what goes to AI providers. */
export default function PrivacyAndApprovals() {
  const { t } = useLingui();
  const router = useRouter();
  const colorScheme = useResolvedAppearance();
  const approvals = useApprovalSettings(ACCOUNT_SETTINGS);
  const allowAllRows = useAllowAllSettingsRows(
    <SettingsRowIcon ios="clock" android="time-outline" />,
  );
  const meRead = accountRpcQuery("me");
  const { data: me, isLoading: loadingAccount } = useScreenQuery(meRead);
  const chatSave = useSave({
    target: ACCOUNT_SETTINGS,
    save: async (chatPreferences: AccountChatPreferencesPatch, send) => {
      queryClient.setQueryData(
        meRead.queryKey,
        await send("preferences/update", { chatPreferences }),
      );
    },
    stale: [meRead.queryKey],
    onFailed: () => Alert.alert(t`Could not save`),
  });
  const chatSaveDisabled = loadingAccount || chatSave.pending;
  const loadRemoteImages = useSyncExternalStore(
    subscribeRemoteImages,
    getCachedRemoteImagesEnabled,
    () => false,
  );
  const trustedSites = useTrustedLinkSites();
  useFocusEffect(
    useCallback(() => {
      void bestEffort("load trusted sites", loadTrustedLinkSites());
    }, []),
  );

  function removeTrustedSite(site: string) {
    void removeTrustedLinkSite(site).catch((cause: unknown) =>
      Alert.alert(t`Could not continue`, errorText(cause, t`Try again.`)),
    );
  }

  return (
    <SettingsScreen>
      <SettingsGroup>
        <ApprovalModeRow
          approvals={approvals}
          leading={<SettingsRowIcon ios="checkmark.shield" android="shield-checkmark-outline" />}
        />
        {allowAllRows}
        {approvals.ruleCount ? (
          <ApprovalRulesRow
            count={approvals.ruleCount}
            leading={<SettingsRowIcon ios="list.bullet" android="list-outline" />}
            onPress={() => router.push("/approvals")}
          />
        ) : null}
      </SettingsGroup>
      <SettingsGroup label={t`Images and links`}>
        <SettingsSwitch
          label={t`Load web images automatically`}
          detail={t`Not recommended. An image in a reply can carry what you told your bot to whoever wrote its address.`}
          value={loadRemoteImages}
          onChange={(checked) => {
            if (!checked) {
              void setRemoteImagesPreference("off");
              return;
            }
            Alert.alert(
              t`Load web images without asking?`,
              t`A web page or email your bot reads can tell it to put an image in its reply whose address holds your chat, memory or mail. With this on, the image loads as soon as the reply shows, and that data goes to the image's site.`,
              [
                { text: t`Keep it off`, style: "cancel" },
                {
                  text: t`Turn on anyway`,
                  style: "destructive",
                  onPress: () => void setRemoteImagesPreference("on"),
                },
              ],
            );
          }}
        />
        {me?.chatPreferences?.openLinksWithoutPrompt === undefined ? null : (
          <SettingsSwitch
            label={t`Open links without asking`}
            detail={t`A link from a bot can lead somewhere other than it shows.`}
            value={me.chatPreferences.openLinksWithoutPrompt}
            disabled={chatSaveDisabled}
            onChange={(openLinksWithoutPrompt) => chatSave.run({ openLinksWithoutPrompt })}
          />
        )}
      </SettingsGroup>
      {trustedSites.length > 0 ? (
        <SettingsGroup accessibilityLabel={t`Trusted sites`} label={t`Trusted sites`}>
          {trustedSites.map((site) => (
            <MenuView
              key={site}
              actions={[
                {
                  id: "remove",
                  title: t`Remove`,
                  image: "trash",
                  attributes: { destructive: true },
                },
              ]}
              colorScheme={colorScheme}
              onPressAction={() => removeTrustedSite(site)}
              title={site}
            >
              <SettingsRow accessible accessibilityRole="button" title={site} />
            </MenuView>
          ))}
        </SettingsGroup>
      ) : null}

      <SettingsGroup>
        <SettingsRow
          accessibilityRole="button"
          chevron="right"
          onPress={() => router.push("/ai-data-sharing")}
          title={t`AI data sharing`}
        />
      </SettingsGroup>
    </SettingsScreen>
  );
}
