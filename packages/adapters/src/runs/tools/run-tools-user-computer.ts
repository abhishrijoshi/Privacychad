import type { AgentToolExecutionResult } from "@rakazo/adapter-kit";
import type { ApprovalMode } from "@rakazo/core";
import { redactSecrets } from "@rakazo/core";
import { bestEffort, getLogger } from "@rakazo/logging";
import { internalAgentToolResult } from "../../approvals/approval-effect.js";
import {
  hasScreenControl,
  USER_COMPUTER_ACT_TOOL,
  USER_COMPUTER_OBSERVE_TOOL,
  USER_COMPUTER_SCREEN_TOOLS,
  USER_COMPUTER_SHELL_TOOL,
  USER_COMPUTER_TOOLS,
  userComputerAppName,
} from "../../computers/host/user-computer-tools.js";
import type { UserDevice, UserDeviceGateway } from "../../computers/host/user-device-protocol.js";
import type {
  HostScreenAction,
  HostScreenActResult,
  HostScreenObservation,
} from "../../computers/screens/host-screen.js";
import {
  hostScreenMethods,
  screenTargetError,
  windowsScreenActionError,
} from "../../computers/screens/host-screen.js";
import { USE_TOOL } from "../../tools/builtin.tool-definition.js";
import { computerTools } from "../../tools/builtin-computer.tool-definition.js";
import type { RunContext } from "../assembly/run-context.js";
import { isRunTaintedBeyondOwnComputer } from "../assembly/run-context.js";
import { lastDeviceValue, runHostShell } from "./host-shell.js";
import type { ToolCall } from "./run-tool-gate.js";

export {
  hasScreenControl,
  USER_COMPUTER_ACT_TOOL,
  USER_COMPUTER_OBSERVE_TOOL,
  USER_COMPUTER_SCREEN_TOOLS,
  USER_COMPUTER_SHELL_TOOL,
  USER_COMPUTER_TOOLS,
  userComputerAppName,
};

/** Whether the run's owner has a desktop paired, or could pair one. */
export type UserComputerState = "paired" | "unpaired" | undefined;

const USER_COMPUTER_UNAVAILABLE =
  'The user\'s computer is not connected. If the task needs it, ask them to open the privacychad desktop app and turn on "Let bots use this computer" in its settings.';

/**
 * Whose own computer this run may reach: the bot owner's, when their own message started it or it
 * is one of their routines they let use it (see routineRunUsesOwnerComputer). Other routines,
 * webhooks, channels, other bots and other people's messages reach no one's.
 */
export function userComputerOwner(input: {
  trigger: string;
  sourceRole: string | undefined;
  messagingChannelRun: boolean;
  runUserId: string;
  botUserId: string;
  ownerComputerRoutine: boolean;
}): string | undefined {
  if (input.messagingChannelRun || input.runUserId !== input.botUserId) return undefined;
  const allowed =
    input.trigger === "routine"
      ? input.ownerComputerRoutine
      : (input.trigger === "user" || input.trigger === "follow_up") && input.sourceRole === "user";
  return allowed ? input.runUserId : undefined;
}

/**
 * The user's own computer asks a person first in Ask and Auto, whatever the rules allow, until they
 * choose "Allow in this space"; Never ask runs it, since pairing was consent, and a block refuses it. These tools run
 * only in the user's own runs (see userComputerOwner), so any effect of them past "intended" in
 * this space traces back to that approval. Removing every paired computer ends it, so pairing again
 * asks again. Screen control is approved per app. A routine runs unattended, so once it has read
 * outside content, such as a fetched page, every call asks again whatever the mode or earlier
 * approvals. The owner's own computer output does not count, so a routine can take several steps.
 */
export async function userComputerGate(
  ctx: RunContext,
  blocked: boolean,
  name: string,
  args: Record<string, unknown>,
  mode: ApprovalMode,
): Promise<"deny" | "allow" | "ask"> {
  if (blocked) return "deny";
  if (ctx.run.trigger === "routine" && (await isRunTaintedBeyondOwnComputer(ctx))) return "ask";
  // Pairing the desktop was the owner's consent; Never ask does not ask again.
  if (mode === "never") return "allow";
  const { deps, run } = ctx;
  const pairedSince = await deps.userDevices?.pairedSince(run.userId);
  if (!pairedSince) return "ask";
  if (!USER_COMPUTER_SCREEN_TOOLS.has(name)) {
    const where = computerApprovalWhere(run, pairedSince);
    const allowed = await deps.prisma.externalEffect.findFirst({
      where: { ...where, kind: USER_COMPUTER_SHELL_TOOL },
      select: { id: true },
    });
    return allowed ? "allow" : "ask";
  }
  const app = userComputerAppName(args.app).toLowerCase();
  if (!app) return "ask";
  return (await screenApprovalId(deps.prisma, run, pairedSince, app)) ? "allow" : "ask";
}

function computerApprovalWhere(run: { userId: string; spaceId: string }, pairedSince: Date) {
  return {
    spaceId: run.spaceId,
    status: { in: ["approved", "executing", "completed", "uncertain"] },
    createdAt: { gte: pairedSince },
    run: { userId: run.userId },
  };
}

export async function screenApprovalId(
  prisma: RunContext["deps"]["prisma"],
  run: { userId: string; spaceId: string },
  pairedSince: Date,
  app: string | { bundleId: string },
  live?: { deviceId: string; approvalId?: string },
): Promise<string | undefined> {
  const where = {
    ...computerApprovalWhere(run, pairedSince),
    ...(live && {
      // Unattended routines can use this device but cannot establish live chat consent.
      run: {
        userId: run.userId,
        trigger: { in: ["user", "follow_up"] },
        sourceMessage: { role: "user", authorUserId: run.userId },
        bot: { conversationMode: "private" },
      },
      status: "completed" as const,
      result: { path: ["deviceId"], equals: live.deviceId },
      ...(live.approvalId && { id: live.approvalId }),
    }),
  };
  // A Mac live grant must match the identity the driver observed, not a requested display name.
  if (typeof app !== "string") {
    const match = await prisma.externalEffect.findFirst({
      where: {
        ...where,
        kind: { in: [...USER_COMPUTER_SCREEN_TOOLS] },
        status: "completed",
        AND: [{ result: { path: ["bundleId"], equals: app.bundleId } }],
      },
      select: { id: true },
    });
    return match?.id;
  }
  // Every screen action records an effect, so page through them rather than cap the search.
  let cursor: string | undefined;
  for (;;) {
    const page = await prisma.externalEffect.findMany({
      where: {
        ...where,
        kind: { in: [...USER_COMPUTER_SCREEN_TOOLS] },
      },
      select: { id: true, request: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: SCREEN_APPROVAL_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const match = page.find(
      (effect) =>
        userComputerAppName((effect.request as { app?: unknown } | null)?.app).toLowerCase() ===
        app,
    );
    if (match || live?.approvalId || page.length < SCREEN_APPROVAL_PAGE) return match?.id;
    cursor = page.at(-1)!.id;
  }
}

const SCREEN_APPROVAL_PAGE = 200;

/** Checked again at execution: the desktop can disconnect or be revoked after the offer. */
async function connectedUserComputer(ctx: RunContext, computerId?: string) {
  const owner = ctx.source.userComputerOwner;
  const devices = ctx.deps.userDevices;
  if (!owner || !devices) return undefined;
  let device: UserDevice | null;
  try {
    device = await devices.connected(owner, computerId);
  } catch (error) {
    // A failed lookup is not a disconnected computer: asking the user to reconnect would mislead.
    getLogger().warn("user_computer.lookup_failed", { error });
    return { error: LOOKUP_FAILED };
  }
  return device ? { owner, devices, device } : undefined;
}

/** Why the computer a call reaches cannot run that tool: offered while any paired one can. */
function userComputerMismatch(
  name: string,
  device: { platform?: string; screenOnly?: boolean },
  actions?: readonly HostScreenAction[],
): string | undefined {
  if (USER_COMPUTER_SCREEN_TOOLS.has(name)) {
    if (!hasScreenControl(device.platform)) return NO_SCREEN_CONTROL;
    return device.platform === "win32" && actions ? windowsScreenActionError(actions) : undefined;
  }
  return device.screenOnly ? SCREEN_ONLY : undefined;
}

/**
 * Checked before the approval card, so the user is not asked about a call that computer cannot
 * run. Offline or unchecked is left to the call, which reports it.
 */
export async function userComputerCallRefusal(
  ctx: RunContext,
  name: string,
  args: Record<string, unknown>,
): Promise<
  | { reason: "user_computer_invalid_arguments" | "user_computer_unsupported"; message: string }
  | undefined
> {
  const actions = name === USER_COMPUTER_ACT_TOOL ? parseScreenActions(args.actions) : undefined;
  if (typeof actions === "string")
    return { reason: "user_computer_invalid_arguments", message: actions };
  if (USER_COMPUTER_SCREEN_TOOLS.has(name) && !userComputerAppName(args.app))
    return { reason: "user_computer_invalid_arguments", message: INVALID_APP };
  const target = requestedComputer(args);
  if (target.error) return { reason: "user_computer_invalid_arguments", message: target.error };
  const connected = await connectedUserComputer(ctx, target.computerId);
  if (!connected || "error" in connected) return undefined;
  const mismatch = userComputerMismatch(name, connected.device, actions);
  return mismatch ? { reason: "user_computer_unsupported", message: mismatch } : undefined;
}

/**
 * For the approval card only: what the call takes, with the chosen computer's name in place of its
 * id. The call ignores any other argument, so the model cannot name a computer in one. The id stays
 * when it has no name, or a name another of the owner's computers shares.
 */
export async function userComputerCardArgs(
  ctx: RunContext,
  toolName: string,
  args: Record<string, unknown>,
) {
  const tool = computerTools.find((candidate) => candidate.name === toolName);
  const taken = Object.keys(tool?.inputSchema.properties ?? {});
  const shown = Object.fromEntries(Object.entries(args).filter(([key]) => taken.includes(key)));
  const { computerId, ...rest } = shown;
  const owner = ctx.source.userComputerOwner;
  const devices = ctx.deps.userDevices;
  if (computerId === undefined || !owner || !devices) return shown;
  const computers = await bestEffort("name the approval card's computer", devices.list(owner));
  // On one line, since the computer chose its name.
  const names = new Map(
    computers?.map(({ deviceId, name }) => [deviceId, name.replace(/\s+/g, " ").trim()]),
  );
  const name = names.get(String(computerId));
  const unique = [...names.values()].filter((other) => other === name).length === 1;
  // First, since a long command is cut at the end of the card.
  return name && unique ? { computer: name, ...rest } : shown;
}

const INVALID_APP = "app must name an app on the user's computer.";
const LOOKUP_FAILED = "Could not reach the user's computer just now. Try again shortly.";

const TARGET_UNAVAILABLE =
  "The selected computer is disconnected or not allowed for this user. Use user_computer_list to see available computers.";
const SCREEN_ONLY =
  "That computer allows screen control only. Use the screen tools, or pass another computerId from user_computer_list.";
const NO_SCREEN_CONTROL =
  "That computer has no screen control. Use user_computer_list and pass the computerId of a Mac or Windows computer.";

function requestedComputer(args: Record<string, unknown>): { computerId?: string; error?: string } {
  const { computerId } = args;
  if (computerId === undefined) return {};
  if (
    typeof computerId !== "string" ||
    !computerId ||
    computerId.length > 64 ||
    computerId !== computerId.trim()
  )
    return { error: "computerId must match an id from user_computer_list exactly." };
  return { computerId };
}

/**
 * A paused turn's calls whose paired computer is offline now, so restoring it waits as it would
 * for a tool not offered. An id that is not paired, or a failed lookup, is left to the call.
 */
export async function offlineUserComputerCalls(
  devices: UserDeviceGateway,
  owner: string,
  calls: readonly { id: string; name: string; arguments: Record<string, unknown> }[],
): Promise<Set<string>> {
  const offline = new Set<string>();
  // Screen tools are deferred, so the model reaches them through use_tool.
  const unwrapped = calls.map((call) =>
    call.name === USE_TOOL &&
    call.arguments.arguments &&
    typeof call.arguments.arguments === "object"
      ? {
          id: call.id,
          name: String(call.arguments.name),
          arguments: call.arguments.arguments as Record<string, unknown>,
        }
      : call,
  );
  if (!unwrapped.some((call) => USER_COMPUTER_TOOLS.has(call.name))) return offline;
  const computers = await bestEffort("list the paused call's computers", devices.list(owner));
  if (!computers?.length) return offline;
  for (const call of unwrapped) {
    if (!USER_COMPUTER_TOOLS.has(call.name)) continue;
    const target = requestedComputer(call.arguments);
    if (target.error) continue;
    if (target.computerId) {
      const named = computers.filter((computer) => computer.deviceId === target.computerId);
      if (named.length && !named.some((computer) => computer.connected)) offline.add(call.id);
      continue;
    }
    // Without an id it waits while a paired computer could run it but none of those is connected.
    // Otherwise it resumes, and a refusal tells the bot which computerId to pass.
    const able = computers.filter((computer) => !userComputerMismatch(call.name, computer));
    if (able.length && !able.some((computer) => computer.connected)) offline.add(call.id);
  }
  return offline;
}

export async function userComputerList(ctx: RunContext, call: ToolCall) {
  const owner = ctx.source.userComputerOwner;
  const devices = ctx.deps.userDevices;
  if (!owner || !devices) return call.finish({ error: USER_COMPUTER_UNAVAILABLE });
  const computers = (await devices.list(owner))
    .filter((device) => device.connected)
    .map((device) => ({
      computerId: device.deviceId,
      name: device.name,
      platform: device.platform,
      bound: device.bound === true,
    }));
  return call.finish({ computers });
}

export async function userComputerShell(ctx: RunContext, call: ToolCall) {
  const target = requestedComputer(call.args);
  if (target.error) return call.finish({ error: target.error });
  const connected = await connectedUserComputer(ctx, target.computerId);
  if (!connected)
    return call.finish({
      error: target.computerId ? TARGET_UNAVAILABLE : USER_COMPUTER_UNAVAILABLE,
    });
  if ("error" in connected) return call.finish(connected);
  const mismatch = userComputerMismatch(call.name, connected.device);
  if (mismatch) return call.finish({ error: mismatch });
  const { owner, devices } = connected;
  const { deviceId } = connected.device;
  return runHostShell(ctx, call, {
    request: (input, signal) => devices.request(owner, input, signal, deviceId),
    failed: "The user's computer did not finish the command",
  });
}

export function userComputerObserve(ctx: RunContext, call: ToolCall) {
  const query = typeof call.args.query === "string" ? call.args.query.trim() : "";
  return userComputerScreen(ctx, call, {
    method: "screenObserve",
    app: userComputerAppName(call.args.app),
    ...(query ? { query } : {}),
  });
}

function parseScreenActions(value: unknown): HostScreenAction[] | string {
  const actions = hostScreenMethods.screenAct.actions.safeParse(value);
  if (actions.success) return screenTargetError(actions.data) ?? actions.data;
  const issue = actions.error.issues[0];
  const where = issue?.path.length ? `actions.${issue.path.join(".")}: ` : "actions: ";
  return `${where}${issue?.message ?? "invalid"}`;
}

export function userComputerAct(ctx: RunContext, call: ToolCall) {
  const actions = parseScreenActions(call.args.actions);
  if (typeof actions === "string") return call.finish({ error: actions });
  return userComputerScreen(ctx, call, {
    method: "screenAct",
    app: userComputerAppName(call.args.app),
    actions,
  });
}

type ScreenRequest =
  | { method: "screenObserve"; app: string; query?: string }
  | { method: "screenAct"; app: string; actions: HostScreenAction[] };

/** The device gets the app name the approval card showed, never the raw argument. */
async function userComputerScreen(ctx: RunContext, call: ToolCall, request: ScreenRequest) {
  if (!request.app) return call.finish({ error: INVALID_APP });
  const target = requestedComputer(call.args);
  if (target.error) return call.finish({ error: target.error });
  const connected = await connectedUserComputer(ctx, target.computerId);
  if (!connected)
    return call.finish({
      error: target.computerId ? TARGET_UNAVAILABLE : USER_COMPUTER_UNAVAILABLE,
    });
  if ("error" in connected) return call.finish(connected);
  const mismatch = userComputerMismatch(
    call.name,
    connected.device,
    request.method === "screenAct" ? request.actions : undefined,
  );
  if (mismatch) return call.finish({ error: mismatch });
  const { owner, devices } = connected;
  const { deviceId } = connected.device;
  const { signal } = ctx.context;
  try {
    const value = await lastDeviceValue(
      devices.request<HostScreenObservation | HostScreenActResult>(
        owner,
        { ...request, botId: ctx.bot.id, botName: ctx.bot.name, runId: ctx.runId },
        signal,
        deviceId,
      ),
    );
    if (request.method === "screenObserve")
      return call.finish(
        screenToolResult(ctx, deviceId, value as HostScreenObservation, "observed"),
      );
    const acted = value as HostScreenActResult;
    const total = request.actions.length;
    const note = `completed ${acted.completed} of ${total} action${total === 1 ? "" : "s"}${
      acted.error ? `; stopped: ${redactSecrets(acted.error, ctx.secrets)}` : ""
    }`;
    return call.finish(
      acted.observation
        ? screenToolResult(ctx, deviceId, acted.observation, note)
        : { completed: acted.completed, ...(acted.error ? { error: note } : {}) },
    );
  } catch (error) {
    if (signal.aborted) throw error;
    const reason = redactSecrets(
      error instanceof Error ? error.message : "screen control failed",
      ctx.secrets,
    );
    return call.finish({ error: `The user's computer did not finish: ${reason}` });
  }
}

/** Only device and app identity, window title and size are stored; the rows and screenshot reach the model alone. */
function screenToolResult(
  ctx: RunContext,
  deviceId: string,
  observation: HostScreenObservation,
  note: string,
): AgentToolExecutionResult {
  const image = ctx.computer.acceptsImages ? observation.image : undefined;
  const details = {
    app: observation.app,
    ...(observation.bundleId ? { bundleId: observation.bundleId } : {}),
    ...(observation.title ? { title: redactSecrets(observation.title, ctx.secrets) } : {}),
    ...(image ? { width: image.width, height: image.height } : {}),
  };
  return internalAgentToolResult({
    kind: "agent_tool_result",
    content: [
      {
        type: "text",
        text: `${note}\n${JSON.stringify(details)}\n${redactSecrets(observation.tree, ctx.secrets)}`,
      },
      ...(image ? [{ type: "image" as const, data: image.data, mimeType: image.mimeType }] : []),
    ],
    details: { ...details, deviceId },
  });
}
