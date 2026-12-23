import type { ApprovalMode } from "@rakazo/core";
import { MAX_APPROVAL_DETAIL_LENGTH } from "../../approvals/approval-ask.js";
import type { ServerAccessState } from "../../computers/host/server-access.js";
import {
  othersJoinedRun,
  ownersTicket,
  SERVER_SHELL_TOOL,
  serverAccessState,
} from "../../computers/host/server-access.js";
import type { RunContext } from "../assembly/run-context.js";
import { runHostShell } from "./host-shell.js";
import type { ToolCall } from "./run-tool-gate.js";

export { SERVER_SHELL_TOOL };

const NOT_ALLOWED =
  "This agent may not use the server now. Its owner turns that on in the agent's settings. It works only while nobody else can use the agent, in what the owner types to it in the app and in tasks only they wrote.";
const TOO_LONG =
  "The command is too long to show its owner in full. Split it, or write a script with one command and run it with another.";

/** This run's leave to use the server at this moment. */
async function currentAccess(ctx: RunContext): Promise<ServerAccessState | undefined> {
  const allowed = ctx.source.serverAccessRun;
  if (!allowed) return undefined;
  const { deps, run, runId } = ctx;
  // Text from a routine, webhook, chat app, call or API that joined this run is not the owner's.
  if ((await ctx.trust.receivedOutsideMessage()) || (await othersJoinedRun(deps.prisma, runId)))
    return undefined;
  if (allowed.ticketId && !(await ownersTicket(deps.prisma, run, allowed.ticketId)))
    return undefined;
  return serverAccessState(deps, run);
}

/** Checked before the approval card, so no one is asked about a command that cannot run. */
export async function serverShellRefusal(
  ctx: RunContext,
  args: Record<string, unknown>,
): Promise<string | undefined> {
  // The card must show all of what would run.
  if (`cd ${args.cwd ?? ""}\n${args.command ?? ""}`.length > MAX_APPROVAL_DETAIL_LENGTH)
    return TOO_LONG;
  return (await currentAccess(ctx)) ? undefined : NOT_ALLOWED;
}

/**
 * In Ask and Auto the first command waits for the owner, whatever the rules allow; pressing Allow
 * covers this agent's later commands until its switch is turned off. Never ask runs it, since
 * turning the switch on was consent, but does not count as that Allow. A block refuses it.
 */
export async function serverShellGate(
  ctx: RunContext,
  blocked: boolean,
  mode: ApprovalMode,
): Promise<"deny" | "allow" | "ask"> {
  if (blocked) return "deny";
  if (mode === "never") return "allow";
  return (await currentAccess(ctx))?.approved ? "allow" : "ask";
}

export async function serverShell(ctx: RunContext, call: ToolCall) {
  // Checked again: the switch can be turned off while the call waits for its approval.
  const refused = await serverShellRefusal(ctx, call.args);
  const access = ctx.deps.serverAccess;
  if (refused || !access) return call.finish({ error: refused ?? NOT_ALLOWED });
  return runHostShell(ctx, call, {
    request: (input, signal) => access.host.stream(input, signal),
    failed: "The server did not finish the command",
  });
}
