import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useExpiredModelSignIn, useExpiringModelSignIn } from "@rakazo/chat-ui/hooks";
import { modelConnectionNames } from "@rakazo/contracts";
import { daysUntilSignInExpiry } from "@rakazo/core";
import { localizeModelEntry } from "@rakazo/i18n/model-provider";
import { useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createDevicePreference } from "../preferences/device-preference";
import { rpcQuery } from "../query/query";
import { useScreenQuery } from "../query/screen-query";
import { ACCOUNT_SETTINGS } from "../query/settings-target";
import { openModelConnection } from "./model-connection-request";

/** The notice this device closed: one connection with one end date, so the next one shows again. */
const closedNotice = createDevicePreference<string>({
  key: "rakazo.signInNoticeClosed",
  parse: (raw) => raw ?? "",
  serialize: (value) => value || null,
});

function useClosedNotice() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    void closedNotice.load().then(() => setLoaded(true));
  }, []);
  return { loaded, key: useSyncExternalStore(closedNotice.subscribe, closedNotice.get) };
}

/**
 * Names the connection whose expired sign-in failed the run, and surfaces any active
 * subscription sign-in nearing expiry with a direct path to sign in again. With `ended`, one
 * that already expired is surfaced too, for a screen that shows no failed run.
 */
export function useModelSignIn(failedRunId: string | null, { ended = false } = {}) {
  const { t } = useLingui();
  const router = useRouter();
  const credentials = useScreenQuery(rpcQuery("models/credentials"));
  const { expired, renewed } = useExpiredModelSignIn(credentials, failedRunId);
  const { expiring } = useExpiringModelSignIn(credentials.data);
  const due =
    (ended ? credentials.data?.find((entry) => entry.reconnectRequired) : undefined) ?? expiring;
  const dueKey = due ? `${due.id}:${due.reconnectRequired ? "ended" : due.signInExpiresAt}` : "";
  const closed = useClosedNotice();
  const notice = due && closed.loaded && closed.key !== dueKey ? due : undefined;
  const needsCatalog = Boolean(expired || notice);
  const catalog = useScreenQuery(rpcQuery("models/list"), {
    enabled: needsCatalog,
    onFocus: false,
  }).data;

  const nameOf = (entry: NonNullable<typeof expired>) =>
    modelConnectionNames(
      localizeModelEntry(
        catalog?.find((item) => item.provider === entry.provider) ?? { provider: entry.provider },
      ),
      entry,
      credentials.data,
    ).connectionName;

  const openFor = (entry: NonNullable<typeof expired>) => () => {
    const requestId = openModelConnection({
      provider: entry.provider,
      credentialId: entry.id,
      makeDefault: false,
      target: ACCOUNT_SETTINGS,
      // Signing in returns to the chat, where the reply can run again.
      onSaved: () => void credentials.refetch(),
    });
    router.push({ pathname: "/model-connection", params: { requestId } });
  };

  const summaryOf = (entry: NonNullable<typeof expired>) => {
    const name = nameOf(entry);
    if (entry.reconnectRequired || !entry.signInExpiresAt)
      return t`Your ${ph({ name })} sign-in expired.`;
    const days = daysUntilSignInExpiry(entry.signInExpiresAt);
    return days <= 0
      ? t`Your ${ph({ name })} sign-in ends today.`
      : days === 1
        ? t`Your ${ph({ name })} sign-in ends tomorrow.`
        : t`Your ${ph({ name })} sign-in ends in ${ph({ days })} days.`;
  };
  const expiringNotice = notice
    ? {
        summary: summaryOf(notice),
        open: openFor(notice),
        dismiss: () => void closedNotice.set(dueKey),
      }
    : null;

  if (renewed) return { renewed, summary: t`You're signed in again.`, expiring: null };
  if (!expired) return { renewed, expiring: expiringNotice };
  return {
    renewed,
    summary: summaryOf(expired),
    open: openFor(expired),
    expiring: null,
  };
}
