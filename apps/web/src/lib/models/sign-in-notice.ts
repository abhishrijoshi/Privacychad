import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { ModelCredential } from "@rakazo/contracts";
import { modelConnectionNames } from "@rakazo/contracts";
import { localizeModelEntry } from "@rakazo/i18n/model-provider";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../query/query";

/** What the person calls a connection; reads the provider catalog only once one is needed. */
export function useConnectionNames(
  credentials: readonly ModelCredential[] | undefined,
  needed: boolean,
) {
  const queries = useSpaceQueries();
  const catalog = useQuery({ ...queries.models.list.queryOptions(), enabled: needed }).data;
  return (entry: ModelCredential) =>
    modelConnectionNames(
      localizeModelEntry(
        catalog?.find((item) => item.provider === entry.provider) ?? { provider: entry.provider },
      ),
      entry,
      credentials,
    ).connectionName;
}

/** "Your Claude sign-in ends in 3 days." */
export function useSignInEndsText() {
  const { t } = useLingui();
  return (name: string, days: number) =>
    days <= 0
      ? t`Your ${ph({ name })} sign-in ends today.`
      : days === 1
        ? t`Your ${ph({ name })} sign-in ends tomorrow.`
        : t`Your ${ph({ name })} sign-in ends in ${ph({ days })} days.`;
}
