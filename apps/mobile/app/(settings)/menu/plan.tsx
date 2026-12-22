import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { UsageSummary } from "@rakazo/contracts";
import {
  modelCreditsUsd,
  OPENAI_COMPATIBLE_PROVIDER_ID,
  planWindowRemainingPercent,
} from "@rakazo/contracts";
import { formatCompactCount } from "@rakazo/core";
import {
  customUsageNames,
  formatUsageCost,
  usageModelCatalog,
  usageModelKey,
  usageModelLabels,
} from "@rakazo/core/usage-model-labels";
import { customUsageNote, formatResetWait } from "@rakazo/i18n/billing";
import { SettingsGroup, SettingsRow } from "../../../components/settings/settings-group";
import { SettingsLinkRow, SettingsRowIcon } from "../../../components/settings/settings-link-row";
import { SettingsScreen } from "../../../components/settings/settings-screen";
import {
  SpendingLimitRow,
  useSpendingStatus,
} from "../../../components/settings/spending-limit-row";
import { dateLocaleForUi, useUiLocale } from "../../../lib/i18n/i18n";
import { accountRpcQuery, queryClient, rpcQuery, useSave } from "../../../lib/query/query";
import { useScreenQuery } from "../../../lib/query/screen-query";
import { ACCOUNT_SETTINGS } from "../../../lib/query/settings-target";

/** The plan, ways to pay, the spending limit, and what the bots have used. */
export default function PlanAndUsage() {
  const { t } = useLingui();
  const locale = useUiLocale();
  const me = useScreenQuery(accountRpcQuery("me")).data;
  const spending = useSpendingStatus();
  // Billing and usage follow the Space the app shows, as the plan is its organization's.
  const usage = useScreenQuery(rpcQuery("usage/summary")).data;
  // Subscription allowances and a credit balance show only for members who have them.
  const plansRead = rpcQuery("usage/limits", { includeUnavailable: true });
  const plans = useScreenQuery(plansRead).data ?? [];
  const billing = useScreenQuery(rpcQuery("billing/status")).data;
  const planUsage = billing?.planUsage;
  const planEnding = billing?.cancelAtPeriodEnd ?? false;
  const creditsUsd = billing && !billing.planUsage ? modelCreditsUsd(billing) : null;
  const media = billing?.media;

  const count = new Intl.NumberFormat(dateLocaleForUi(locale));
  const usd = new Intl.NumberFormat(dateLocaleForUi(locale), {
    style: "currency",
    currency: "USD",
  });
  type UsageRow = Pick<UsageSummary, "totalTokens" | "costUsd" | "partial">;
  // A `+` marks a figure some of the calls did not report.
  const tokenCount = ({ totalTokens, partial }: UsageRow) =>
    totalTokens == null
      ? "—"
      : `${formatCompactCount(totalTokens, dateLocaleForUi(locale))}${partial?.includes("totalTokens") ? "+" : ""}`;
  const cost = ({ costUsd, partial }: UsageRow) =>
    costUsd == null ? undefined : formatUsageCost(usd, costUsd, partial?.includes("costUsd"));
  const usageFooter = usage?.partial?.some((key) => key === "totalTokens" || key === "costUsd")
    ? t`+ means some calls did not report this figure.`
    : undefined;
  const usageBlock = (
    <SettingsRow
      key="usage"
      accessible
      title={t`Usage`}
      detail={
        usage
          ? t`${ph({ runs: count.format(usage.runs) })} runs, ${ph({ tokens: tokenCount(usage) })} tokens`
          : undefined
      }
      value={usage ? cost(usage) : undefined}
    />
  );
  const planReset = planUsage ? formatResetWait(planUsage.resetsAt) : "";
  const creditsRow = planUsage ? (
    <SettingsRow
      key="credits"
      accessible
      title={t`AI usage`}
      detail={
        !planReset
          ? undefined
          : planEnding
            ? t`Ends in ${ph({ reset: planReset })}`
            : t`Resets in ${ph({ reset: planReset })}`
      }
      value={t`${ph({ percent: Math.round(planUsage.usedPercent) })}% used`}
    />
  ) : creditsUsd !== null ? (
    <SettingsRow
      key="credits"
      accessible
      title={t`Credits`}
      value={t`${ph({ amount: usd.format(creditsUsd) })} left`}
    />
  ) : null;
  const mediaRow = media ? (
    <SettingsRow
      key="media"
      accessible
      title={t`Images and video`}
      value={t`${ph({ left: usd.format(media.leftCents / 100) })} of ${ph({ limit: usd.format(media.limitCents / 100) })} left`}
    />
  ) : null;
  const refreshPlan = useSave({
    target: ACCOUNT_SETTINGS,
    save: async (credentialId: string, send) => {
      queryClient.setQueryData(
        plansRead.queryKey,
        await send("usage/limits", { refresh: true, credentialId, includeUnavailable: true }),
      );
    },
  });
  const period = { session: t`Session`, week: t`Weekly`, month: t`Monthly` };
  const planGroups = plans.map((plan) => {
    const refreshingThis = refreshPlan.pending && refreshPlan.input === plan.credentialId;
    const failedThis = Boolean(refreshPlan.error && refreshPlan.input === plan.credentialId);
    const footer = failedThis
      ? t`Could not refresh allowance.`
      : plan.status === "stale"
        ? t`Showing last reading`
        : undefined;
    return (
      <SettingsGroup
        key={plan.credentialId}
        label={plan.label === plan.name ? plan.name : `${plan.name}, ${plan.label}`}
        footer={footer}
      >
        {plan.windows.length ? (
          plan.windows.map((window) => {
            const reset = formatResetWait(window.resetsAt);
            const remaining = Math.round(planWindowRemainingPercent(window));
            return (
              <SettingsRow
                key={window.period}
                accessible
                title={period[window.period]}
                detail={reset ? t`Resets in ${ph({ reset })}` : undefined}
                value={t`${ph({ remaining })}% left`}
              />
            );
          })
        ) : (
          <SettingsRow key="unavailable" accessible title={t`Allowance unavailable right now.`} />
        )}
        <SettingsRow
          key="refresh"
          accessibilityRole="button"
          disabled={refreshPlan.pending}
          title={refreshingThis ? t`Refreshing…` : t`Refresh`}
          onPress={() => refreshPlan.run(plan.credentialId)}
        />
      </SettingsGroup>
    );
  });
  const enabled = !!usage?.models?.length;
  const credentials = useScreenQuery(rpcQuery("models/credentials"), {
    enabled:
      enabled && !!usage?.models?.some((row) => row.provider === OPENAI_COMPATIBLE_PROVIDER_ID),
  });
  const catalog = useScreenQuery(rpcQuery("models/list"), { enabled });
  const mediaCatalog = useScreenQuery(rpcQuery("models/media", {}), { enabled });
  const customNames = customUsageNames(credentials.data);
  const labels = usageModelLabels(
    usage?.models ?? [],
    usageModelCatalog(catalog.data, mediaCatalog.data),
    catalog.isError || mediaCatalog.isError
      ? t`Model name unavailable`
      : catalog.data && mediaCatalog.data
        ? t`Unlisted model`
        : t`Loading model name…`,
    customNames,
    t`All models`,
  );
  const usageModels = usage?.models?.length ? (
    <SettingsGroup footer={customUsageNote(usage.models, customNames)}>
      {usage.models.map((row) => {
        const key = usageModelKey(row);
        const { label, providerLabel } = labels.byKey.get(key)!;
        const totals = t`${ph({ calls: count.format(row.modelCalls) })} calls, ${ph({ tokens: tokenCount(row) })} tokens`;
        return (
          <SettingsRow
            key={key}
            accessible
            title={label}
            detail={providerLabel ? `${providerLabel}, ${totals}` : totals}
            value={cost(row)}
          />
        );
      })}
    </SettingsGroup>
  ) : null;

  return (
    <SettingsScreen>
      <SettingsGroup>
        {me?.billingEnabled ? (
          <SettingsLinkRow
            title={t`Billing`}
            href="/billing"
            icon={{ ios: "creditcard", android: "card-outline" }}
          />
        ) : null}
        {me?.paymentWalletProvider ? (
          <SettingsLinkRow
            title={t`Wallet`}
            href="/wallet"
            icon={{ ios: "wallet.pass", android: "wallet-outline" }}
          />
        ) : null}
        {spending?.shown ? (
          <SpendingLimitRow
            status={spending}
            leading={<SettingsRowIcon ios="dollarsign.circle" android="cash-outline" />}
          />
        ) : null}
      </SettingsGroup>
      <SettingsGroup footer={usageFooter}>
        {usageBlock}
        {creditsRow}
        {mediaRow}
      </SettingsGroup>
      {planGroups}
      {usageModels}
    </SettingsScreen>
  );
}
