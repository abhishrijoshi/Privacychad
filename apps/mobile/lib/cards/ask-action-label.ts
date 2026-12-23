import { t } from "@lingui/core/macro";
import { ALLOW_ANY_SITE_ANSWER } from "@rakazo/contracts";
import { allowEverySiteLabel, alwaysAllowActionLabel } from "@rakazo/i18n/approval-action";

export type AskAction = { id: string; label: string; outcome?: "created" | "cancelled" };

/**
 * The server's labels on the user's-computer approval, whose "allow" covers the whole space. Cards
 * from before it covered the space carry the older label.
 */
const ALLOW_IN_SPACE = new Set(["Allow in this space", "Allow for this chat"]);

/** The label on a server command, whose "allow" covers that agent from then on. */
const ALLOW_FOR_AGENT = "Allow for this agent";

export function allowsAgent(actions: AskAction[] | undefined): boolean {
  return actions?.some((action) => action.label === ALLOW_FOR_AGENT) ?? false;
}

export function allowsSpace(actions: AskAction[] | undefined): boolean {
  return actions?.some((action) => ALLOW_IN_SPACE.has(action.label)) ?? false;
}

export function askActionLabel(
  action: AskAction,
  { approval, site }: { approval: boolean; site?: string },
): string {
  if (!approval) return action.label;
  if (action.outcome === "created") return t`Create space`;
  if (action.outcome === "cancelled") return t`Cancel`;
  if (action.id === "allow" && ALLOW_IN_SPACE.has(action.label)) return t`Allow in this space`;
  // The server's label when approving makes the change itself, as replacing another bot's instructions.
  if (action.id === "allow" && action.label === "Apply now") return t`Apply now`;
  if (action.id === "allow" && action.label === ALLOW_FOR_AGENT) return t`Allow for this agent`;
  if (action.id === "allow") return t`Allow once`;
  if (action.id === "always") return alwaysAllowActionLabel(action.label, site);
  if (action.id === ALLOW_ANY_SITE_ANSWER) return allowEverySiteLabel();
  if (action.id === "deny") return t`Deny`;
  return action.label;
}
