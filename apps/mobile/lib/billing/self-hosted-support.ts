import { t } from "@lingui/core/macro";
import { bestEffort } from "@rakazo/logging/best-effort";
import * as SecureStore from "expo-secure-store";
import { Alert } from "react-native";
import { currentApiBase } from "../api/api";
import { usesCustomApiBase } from "../api/endpoint";
import { openExternalUrl } from "../platform/open-url";

const ASKED_KEY = "rakazo.self-hosted-support-asked";
// privacychad has no supporter or priority-support pages yet, so the offer stays off until it does.
const SUPPORTER_URL: string | null = null;
const PRIORITY_SUPPORT_URL: string | null = null;

/** Whether there is a way to support privacychad to offer. */
export function selfHostedSupportOffered(): boolean {
  return SUPPORTER_URL !== null && PRIORITY_SUPPORT_URL !== null;
}

let asked = false;

export function selfHosted(): boolean {
  return usesCustomApiBase(currentApiBase());
}

export function showSelfHostedSupport(): void {
  const supporter = SUPPORTER_URL;
  const priority = PRIORITY_SUPPORT_URL;
  if (!supporter || !priority) return;
  Alert.alert(
    t`Support privacychad`,
    t`privacychad is free to self-host. If you'd like to support it, you can do so below.`,
    [
      { text: t`Support for $25 / month`, onPress: () => void openExternalUrl(supporter) },
      {
        text: t`Priority support for $100 / month`,
        onPress: () => void openExternalUrl(priority),
      },
      { text: t`Not now`, style: "cancel" },
    ],
  );
}

/**
 * Asks a self-hosted server's user once per device; Settings keeps the way back. Resolves true
 * when it asked. A failed read leaves the offer for a later inbox visit.
 */
export async function offerSelfHostedSupportOnce(isActive: () => boolean): Promise<boolean> {
  if (asked || !selfHosted() || !selfHostedSupportOffered()) return false;
  asked = true;
  const stored = await bestEffort(
    "self-hosted support read",
    SecureStore.getItemAsync(ASKED_KEY).then((value) => value ?? ""),
  );
  if (stored === "1") return false;
  if (stored === undefined || !isActive()) {
    asked = false;
    return false;
  }
  showSelfHostedSupport();
  // A failed save only means asking once more after a restart.
  await bestEffort("self-hosted support save", SecureStore.setItemAsync(ASKED_KEY, "1"));
  return true;
}

/** Test-only: forget the in-process offer. */
export function resetSelfHostedSupportForTests(): void {
  asked = false;
}
