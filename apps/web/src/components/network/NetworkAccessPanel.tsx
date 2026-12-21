import { Trans, useLingui } from "@lingui/react/macro";
import type { AllowedSiteCheck, NetworkAccess, NetworkAccessLevel } from "@rakazo/contracts";
import { checkAllowedSite } from "@rakazo/contracts";
import { Button, Input, RadioGroup, RadioGroupItem } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";
import { queryClient } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import { errorText } from "../../lib/query/user-error";
import { Notice } from "../Notice";

const QUERY_KEY = ["network-access"] as const;

function useRefusal() {
  const { t } = useLingui();
  return (check: Extract<AllowedSiteCheck, { ok: false }>) =>
    ({
      empty: t`Type a site, like www.example.com.`,
      address: t`Type the site only, like www.example.com, without a page or port.`,
      ip: t`IP addresses can't be added. Type the site's name instead.`,
      too_wide: t`That covers too much. Use a site like *.example.com.`,
      private: t`Addresses on your own network can't be added.`,
      invalid: t`That isn't a site name. Try something like www.example.com.`,
      too_long: t`That name is too long.`,
    })[check.reason];
}

/** Settings > Network access: what the code a bot runs on its computer may reach. */
export function NetworkAccessPanel() {
  const { t } = useLingui();
  const refusal = useRefusal();
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const access = useQuery(
    { queryKey: QUERY_KEY, queryFn: () => rpc.networkAccess.get() },
    queryClient,
  );
  const save = async (patch: { level?: NetworkAccessLevel; sites?: string[] }) => {
    setSaving(true);
    setProblem(null);
    try {
      const next = await rpc.networkAccess.update(patch);
      queryClient.setQueryData<NetworkAccess>(QUERY_KEY, next);
      return true;
    } catch (error) {
      setProblem(errorText(error, t`Could not save Network access.`));
      return false;
    } finally {
      setSaving(false);
    }
  };
  if (access.isError)
    return (
      <Notice tone="error">{errorText(access.error, t`Could not load Network access.`)}</Notice>
    );
  const data = access.data;
  if (!data) return null;
  const add = async () => {
    const checked = checkAllowedSite(draft);
    if (!checked.ok) {
      setProblem(refusal(checked));
      return;
    }
    if (data.sites.includes(checked.site)) {
      setDraft("");
      return;
    }
    if (await save({ sites: [...data.sites, checked.site] })) setDraft("");
  };
  const levels: Array<{ value: NetworkAccessLevel; label: string; detail: string }> = [
    {
      value: "limited",
      label: t`Limited`,
      detail: t`Code reaches only the sites on your list below.`,
    },
    { value: "full", label: t`Full`, detail: t`Code reaches any site.` },
    { value: "none", label: t`None`, detail: t`Code gets no network at all.` },
  ];
  const defaults = new Set(data.defaults);
  const yours = data.sites.filter((site) => !defaults.has(site));
  const kept = data.sites.filter((site) => defaults.has(site));
  const siteRow = (site: string) => (
    <li key={site} className="flex items-center justify-between gap-3 px-4 py-2 text-body">
      <span className="min-w-0 break-all font-mono">{site}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t`Remove ${site}`}
        disabled={saving}
        onClick={() => void save({ sites: data.sites.filter((entry) => entry !== site) })}
      >
        <X className="size-4" />
      </Button>
    </li>
  );
  return (
    <section data-testid="network-access" className="space-y-6">
      <p className="text-body-sm text-muted-foreground">
        <Trans>
          This covers the code your bots run on privacychad's computers: commands, scripts and
          installs. On Limited and None, the computer's firewall lets that code reach only the sites
          below. The browser, and computers of your own that you connect, aren't covered.
        </Trans>
      </p>
      <RadioGroup
        aria-label={t`Network access`}
        value={data.level}
        onValueChange={(value) => void save({ level: value as NetworkAccessLevel })}
      >
        {levels.map((level) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: the wrapped RadioGroupItem is the control.
          <label key={level.value} className="flex cursor-pointer items-start gap-3 py-1.5">
            <RadioGroupItem value={level.value} disabled={saving} className="mt-1" />
            <span>
              <span className="block text-body text-foreground">{level.label}</span>
              <span className="block text-body-sm text-muted-foreground">{level.detail}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      <div className="space-y-3">
        <h3 className="text-body font-medium">
          <Trans>Allowed sites</Trans>
        </h3>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <Input
            aria-label={t`Site to allow`}
            placeholder="www.example.com or *.example.com"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setProblem(null);
            }}
          />
          <Button type="submit" disabled={saving || !draft.trim()}>
            <Trans>Add</Trans>
          </Button>
        </form>
        {problem ? <Notice tone="error">{problem}</Notice> : null}
        {yours.length ? (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {yours.map(siteRow)}
          </ul>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            <Trans>You haven't added any sites yet.</Trans>
          </p>
        )}
        {kept.length ? (
          <>
            <h4 className="text-body-sm text-muted-foreground">
              <Trans>Package sites and GitHub, so installs keep working</Trans>
            </h4>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {kept.map(siteRow)}
            </ul>
          </>
        ) : null}
      </div>
    </section>
  );
}
