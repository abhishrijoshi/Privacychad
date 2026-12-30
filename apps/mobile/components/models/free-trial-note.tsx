import { freeTrialText } from "@rakazo/i18n/billing";
import { useDateLocale } from "../../lib/i18n/i18n";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { SettingsFooter } from "../settings/settings-group";

/** Tells someone connecting their first AI that doing so starts their free trial. */
export function FreeTrialNote({ spaceId }: { spaceId?: string }) {
  const locale = useDateLocale();
  const status = useScreenQuery(rpcQuery("billing/status", undefined, spaceId)).data;
  const trial = status?.freeTrial === "ready" ? freeTrialText(status, locale) : null;
  const note = trial ? `${trial.title}. ${trial.detail}` : null;
  return note ? <SettingsFooter>{note}</SettingsFooter> : null;
}
