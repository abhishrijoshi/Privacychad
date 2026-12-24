import { featureOn } from "@rakazo/contracts";
import { useEffect, useSyncExternalStore } from "react";
import { createDeviceBooleanPreference } from "../composer/device-boolean-preference";

export const allAccounts = createDeviceBooleanPreference("rakazo.inbox.all-accounts", false);

export function useAllAccounts() {
  useEffect(() => {
    void allAccounts.load();
  }, []);
  const chosen = useSyncExternalStore(allAccounts.subscribe, allAccounts.get);
  return featureOn("all_accounts_inbox") && chosen;
}
