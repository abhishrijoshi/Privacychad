import { humanizeToolName } from "@rakazo/core";
import { urlSite } from "@rakazo/core/egress";
import type { InjectionDetector } from "../../privacy/injection-guard.js";
import {
  privacyInjectionDetector,
  textsIn,
  withInjectionNotice,
} from "../../privacy/injection-guard.js";
import type { RunContext } from "../assembly/run-context.js";
import { auditToolCall } from "./run-tool-audit.js";
import { PAGE_BROWSER_TOOL_NAMES } from "./run-tool-selection.js";

/** Where a tool result came from, as the warning and the approval card name it. */
function resultSource(ctx: RunContext, name: string, args: Record<string, unknown>): string {
  const url =
    typeof args.url === "string"
      ? args.url
      : PAGE_BROWSER_TOOL_NAMES.has(name)
        ? ctx.state.pageUrl
        : undefined;
  return (url && urlSite(url)) || humanizeToolName(name);
}

/**
 * Checks outside content a tool returned for instructions aimed at the bot. A flagged result
 * goes back with a warning, and the run remembers it, so its risky actions ask the owner until
 * it ends (see planActionGate). Anything else is returned unchanged.
 */
export async function guardAgainstInjection(
  ctx: RunContext,
  name: string,
  args: Record<string, unknown>,
  result: unknown,
  detector: InjectionDetector | undefined = privacyInjectionDetector(),
): Promise<unknown> {
  if (!detector) return result;
  if (!(await detector.find(textsIn(result)))) return result;
  const source = resultSource(ctx, name, args);
  if (!ctx.state.injectionSource) {
    ctx.state.injectionSource = source;
    await auditToolCall(
      ctx,
      name,
      "success",
      { source },
      {
        action: "security.injection_detected",
        actor: { type: "system", label: "injection guard" },
      },
    );
  }
  return withInjectionNotice(result, source);
}

/** Why the card asks: shown to the owner above what the call would do. */
export function injectionAskReason(source: string): string {
  return `This task read content from ${source} that tried to give the bot instructions, so this action needs your approval.`;
}
