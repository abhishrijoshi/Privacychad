import { useLingui } from "@lingui/react/macro";
import type { NetworkAccessLevel } from "@rakazo/contracts";
import { checkAllowedSite } from "@rakazo/contracts";
import { useState } from "react";
import { Alert } from "react-native";
import {
  SettingsGroup,
  SettingsInputRow,
  SettingsRow,
} from "../../components/settings/settings-group";
import { SettingsScreen } from "../../components/settings/settings-screen";
import { errorText } from "../../lib/api/user-error";
import { accountRpcQuery, queryClient, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { ACCOUNT_SETTINGS } from "../../lib/query/settings-target";

/** Settings > Network access: what the code a bot runs on its computer may reach. */
export default function NetworkAccess() {
  const { t } = useLingui();
  const read = accountRpcQuery("networkAccess/get");
  const access = useScreenQuery(read).data;
  const [draft, setDraft] = useState("");
  const change = useSave({
    target: ACCOUNT_SETTINGS,
    save: async (patch: { level?: NetworkAccessLevel; sites?: string[] }, send) => {
      queryClient.setQueryData(read.queryKey, await send("networkAccess/update", patch));
    },
    stale: [read.queryKey],
    onFailed: (cause) => Alert.alert(t`Network access`, errorText(cause, t`Could not save`)),
  });
  const refusals = {
    empty: t`Type a site, like www.example.com.`,
    address: t`Type the site only, like www.example.com, without a page or port.`,
    ip: t`IP addresses can't be added. Type the site's name instead.`,
    too_wide: t`That covers too much. Use a site like *.example.com.`,
    private: t`Addresses on your own network can't be added.`,
    invalid: t`That isn't a site name. Try something like www.example.com.`,
    too_long: t`That name is too long.`,
  } as const;
  if (!access) return <SettingsScreen>{null}</SettingsScreen>;
  const levels: Array<{ value: NetworkAccessLevel; title: string; detail: string }> = [
    { value: "limited", title: t`Limited`, detail: t`Code reaches only your allowed sites.` },
    { value: "full", title: t`Full`, detail: t`Code reaches any site.` },
    { value: "none", title: t`None`, detail: t`Code gets no network at all.` },
  ];
  const add = () => {
    const checked = checkAllowedSite(draft);
    if (!checked.ok) {
      Alert.alert(t`Allowed sites`, refusals[checked.reason]);
      return;
    }
    if (!access.sites.includes(checked.site))
      change.run({ sites: [...access.sites, checked.site] });
    setDraft("");
  };
  const remove = (site: string) =>
    Alert.alert(t`Remove ${site}?`, t`Code on Limited can no longer reach it.`, [
      { text: t`Cancel`, style: "cancel" },
      {
        text: t`Remove`,
        style: "destructive",
        onPress: () => change.run({ sites: access.sites.filter((entry) => entry !== site) }),
      },
    ]);
  const defaults = new Set(access.defaults);
  const yours = access.sites.filter((site) => !defaults.has(site));
  const kept = access.sites.filter((site) => defaults.has(site));
  return (
    <SettingsScreen>
      <SettingsGroup
        footer={t`This covers the code your bots run on privacychad's computers: commands, scripts and installs. On Limited and None, the computer's firewall lets that code reach only the sites below. The browser, and computers of your own that you connect, aren't covered.`}
      >
        {levels.map((level) => (
          <SettingsRow
            key={level.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: access.level === level.value, disabled: change.pending }}
            title={level.title}
            detail={level.detail}
            value={access.level === level.value ? "✓" : undefined}
            onPress={() => change.run({ level: level.value })}
          />
        ))}
      </SettingsGroup>
      <SettingsGroup
        label={t`Add a site`}
        footer={t`www.example.com, or *.example.com for every subdomain.`}
      >
        <SettingsInputRow
          value={draft}
          onChangeText={setDraft}
          placeholder="www.example.com"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="done"
          onSubmitEditing={add}
        />
        <SettingsRow
          title={t`Add`}
          tinted
          disabled={change.pending || !draft.trim()}
          onPress={add}
        />
      </SettingsGroup>
      {yours.length ? (
        <SettingsGroup label={t`Your sites`}>
          {yours.map((site) => (
            <SettingsRow key={site} title={site} chevron="right" onPress={() => remove(site)} />
          ))}
        </SettingsGroup>
      ) : null}
      {kept.length ? (
        <SettingsGroup label={t`Package sites and GitHub`}>
          {kept.map((site) => (
            <SettingsRow key={site} title={site} chevron="right" onPress={() => remove(site)} />
          ))}
        </SettingsGroup>
      ) : null}
    </SettingsScreen>
  );
}
