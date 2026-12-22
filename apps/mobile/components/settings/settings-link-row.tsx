import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import type { ComponentProps } from "react";
import { useMobileTokens } from "../../lib/native/native";
import { isSettingsReturnPath, openFromSettings } from "../../lib/settings/back-to-settings";
import { isSettingsLink, openFromSettingsSheet } from "../../lib/settings/settings-sheet";
import { NativeSymbol } from "../native/native-symbol";
import { SettingsRow } from "./settings-group";

export type SettingsIcon = Pick<ComponentProps<typeof NativeSymbol>, "ios" | "android">;
export type SettingsLink = { title: string; href: Href; icon: SettingsIcon };

export function SettingsRowIcon({ ios, android }: SettingsIcon) {
  return <NativeSymbol ios={ios} android={android} color={useMobileTokens().mutedForeground} />;
}

/** A settings row that opens another page, inside the sheet or out of it. */
export function SettingsLinkRow({
  title,
  href,
  icon,
  disabled = false,
}: SettingsLink & { disabled?: boolean }) {
  const router = useRouter();
  return (
    <SettingsRow
      accessibilityRole="button"
      chevron="right"
      disabled={disabled}
      leading={<SettingsRowIcon {...icon} />}
      onPress={() => {
        if (isSettingsReturnPath(href)) {
          openFromSettings(router, { pathname: href }, "/account");
        } else if (typeof href === "string" && isSettingsLink(href)) {
          router.push(href);
        } else {
          openFromSettingsSheet(router, href);
        }
      }}
      title={title}
    />
  );
}

/** The key a list of links gives each row. */
export function settingsLinkKey({ href }: SettingsLink): string {
  return typeof href === "string" ? href : href.pathname;
}
