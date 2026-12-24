import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useExpiringModelSignIn } from "@rakazo/chat-ui/hooks";
import { daysUntilSignInExpiry } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, X } from "lucide-react";
import { useConnectionNames, useSignInEndsText } from "../lib/models/sign-in-notice";
import { createStoredPreference } from "../lib/preferences/stored-preference";
import { useSpaceQueries } from "../lib/query/query";
import { useHomeNav } from "./home-nav";

/** The notice this device closed: one connection with one end date, so the next one shows again. */
export const closedSignInNotice = createStoredPreference<string>({
  key: "rakazo.homeSignInNotice.closed",
  parse: (raw) => raw ?? "",
  serialize: (value) => value || null,
});

/** One quiet line when a model sign-in ended or ends soon, before the agents' work stops on it. */
export function TodaySignIn() {
  const { t } = useLingui();
  const nav = useHomeNav();
  const queries = useSpaceQueries();
  const closed = closedSignInNotice.use();
  const credentials = useQuery(queries.models.credentials.queryOptions()).data;
  const ended = credentials?.find((entry) => entry.reconnectRequired);
  const { expiring } = useExpiringModelSignIn(credentials);
  const entry = ended ?? expiring;
  const key = entry ? `${entry.id}:${ended ? "ended" : entry.signInExpiresAt}` : "";
  const shown = entry && key !== closed ? entry : undefined;
  const nameOf = useConnectionNames(credentials, Boolean(shown));
  const endsText = useSignInEndsText();
  if (!shown) return null;
  const name = nameOf(shown);
  return (
    <div role="status" className="h-soft flex items-center gap-2.5 text-body-lg">
      <KeyRound size={16} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
      <p className="min-w-0 flex-1 py-1">
        {ended || !shown.signInExpiresAt
          ? t`Your ${ph({ name })} sign-in expired.`
          : endsText(name, daysUntilSignInExpiry(shown.signInExpiresAt))}{" "}
        <button
          type="button"
          onClick={() => nav.openSettings({ section: "models", provider: shown.provider })}
          className="font-semibold text-(--h-ink) underline underline-offset-3 pointer-coarse:min-h-11"
        >
          <Trans>Sign in again</Trans>
        </button>
      </p>
      <button
        type="button"
        onClick={() => closedSignInNotice.set(key)}
        aria-label={t`Dismiss notice`}
        className="-my-2 grid size-11 shrink-0 place-items-center rounded-full hover:text-(--h-ink)"
      >
        <X size={16} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}
