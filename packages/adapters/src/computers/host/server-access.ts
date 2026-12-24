import type { LabFeature } from "@rakazo/contracts";
import { hasLab, resolveLabs } from "@rakazo/contracts";
import {
  API_CLIENT_NONCE_PREFIX,
  containsMeetingTranscript,
  isCallClientNonce,
  isVerifiedAdmin,
} from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { isOwnerRole } from "@rakazo/db";
import { Agent } from "undici";
import { dispatcherFetch } from "../../network/undici-fetch.js";
import { ticketIdsOfWakes } from "../../tasks/ticket-context.js";
import { HostComputerSandbox } from "./host-computer-sandbox.js";

export const SERVER_SHELL_TOOL = "server_shell";

const CHECK = "Ask the user to check it with infra/compose/server-access.sh status.";
const UNAVAILABLE = `The server connector refused the request, so nothing ran. ${CHECK}`;
const NOT_RUNNING = `The server connector is not running, so the command never started. ${CHECK}`;
const BUSY =
  "The server is already running as many commands as it allows, so this one never started.";

/** The connector that runs commands on the self-hosted server itself, and who may allow it. */
export interface ServerAccess {
  host: Pick<HostComputerSandbox, "stream">;
  token: string;
  /** RAKAZO_ADMIN_EMAILS, lowercased. */
  adminEmails: readonly string[];
}

/** Undefined unless the operator installed the connector (infra/compose/server-access.sh). */
export function serverAccessFromEnv(source: NodeJS.ProcessEnv): ServerAccess | undefined {
  const socketPath = source.SERVER_ACCESS_SOCKET?.trim();
  const token = source.SERVER_ACCESS_TOKEN?.trim();
  if (!socketPath || !token) return undefined;
  const dispatcher = new Agent({ connect: { socketPath } });
  return {
    // The host name is never looked up: every request goes to the socket.
    host: new HostComputerSandbox("http://server-connector", token, {
      fetch: async (input, init) => {
        const response = await dispatcherFetch(input, {
          ...init,
          dispatcher,
        } as RequestInit).catch((error: unknown) => {
          const code = (error as { cause?: { code?: string } } | undefined)?.cause?.code;
          throw code === "ENOENT" || code === "ECONNREFUSED" || code === "EACCES"
            ? new Error(NOT_RUNNING)
            : error;
        });
        if (response.status !== 429) return response;
        await response.body?.cancel();
        throw new Error(BUSY);
      },
      unavailable: UNAVAILABLE,
    }),
    token,
    adminEmails: (source.RAKAZO_ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  };
}

type AccessDeps = {
  prisma: PrismaClient;
  serverAccess?: ServerAccess;
  deploymentLabs?: readonly LabFeature[];
};
type AccessRun = { userId: string; spaceId: string; botId: string };

export interface ServerAccessState {
  since: Date;
  /** The owner pressed Allow on one of this agent's commands since then. */
  approved: boolean;
}

/**
 * Whether anyone but its owner can talk to this agent or change it: their words would reach the
 * server as the owner's.
 */
export async function othersReachBot(
  prisma: Pick<PrismaClient, "spaceMember" | "botMember">,
  bot: { id: string; spaceId: string; userId: string; access: string },
): Promise<boolean> {
  const others = await prisma.spaceMember.findMany({
    where: { spaceId: bot.spaceId, userId: { not: bot.userId } },
    select: { role: true },
  });
  if (!others.length) return false;
  if (bot.access !== "selected" || others.some((member) => isOwnerRole(member.role))) return true;
  const invited = await prisma.botMember.findFirst({
    where: { botId: bot.id, userId: { not: bot.userId } },
    select: { userId: true },
  });
  return invited !== null;
}

/**
 * This run's agent's leave to use the server, or undefined without one. Read from the database
 * every time, so turning off its switch or the lab, sharing it, or losing the admin role stops the
 * next command.
 */
export async function serverAccessState(
  deps: AccessDeps,
  run: AccessRun,
): Promise<ServerAccessState | undefined> {
  if (!deps.serverAccess) return undefined;
  const bot = await deps.prisma.bot.findFirst({
    where: { id: run.botId, spaceId: run.spaceId, userId: run.userId, archivedAt: null },
    select: { serverAccessAt: true, serverApprovedAt: true, access: true },
  });
  if (!bot?.serverAccessAt) return undefined;
  const owner = await deps.prisma.user.findUnique({
    where: { id: run.userId },
    select: {
      labs: true,
      email: true,
      emailVerified: true,
      serverAdmin: true,
      deactivatedAt: true,
      accountTeardownStarted: true,
    },
  });
  if (!owner || !isVerifiedAdmin(deps.serverAccess.adminEmails, owner)) return undefined;
  if (!hasLab(resolveLabs(owner.labs, deps.deploymentLabs), "server_access")) return undefined;
  const { spaceId, userId, botId: id } = run;
  if (await othersReachBot(deps.prisma, { id, spaceId, userId, access: bot.access }))
    return undefined;
  return {
    since: bot.serverAccessAt,
    approved: Boolean(bot.serverApprovedAt && bot.serverApprovedAt >= bot.serverAccessAt),
  };
}

type SentMessage = { clientNonce?: string | null; blocks?: unknown };

const blocksOf = (message: SentMessage) =>
  (Array.isArray(message.blocks) ? message.blocks : []) as {
    kind?: unknown;
    text?: unknown;
    answerMessageId?: unknown;
  }[];

/**
 * Whether a message sent as the owner carries words they may not have written: speech on a call, a
 * meeting's transcript, or text an API key, MCP client or other integration passed on.
 */
export function carriesOthersWords(message: SentMessage): boolean {
  return (
    isCallClientNonce(message.clientNonce) ||
    Boolean(message.clientNonce?.startsWith(API_CLIENT_NONCE_PREFIX)) ||
    blocksOf(message).some(
      ({ text }) => typeof text === "string" && containsMeetingTranscript(text),
    )
  );
}

/**
 * Whether anything said to this run since it began was more than the owner typing in the app: a
 * message that joined it midway, or an answer to one of its questions.
 */
export async function othersJoinedRun(prisma: PrismaClient, runId: string): Promise<boolean> {
  const select = { clientNonce: true, blocks: true } as const;
  const joined = await prisma.steeringMessage.findMany({
    where: { runId, claimedAt: { not: null } },
    select: { message: { select } },
  });
  if (joined.some(({ message }) => carriesOthersWords(message))) return true;
  const said = await prisma.message.findMany({
    where: { runId },
    select: { role: true, ...select },
  });
  if (said.some((message) => message.role === "user" && carriesOthersWords(message))) return true;
  // One message can answer several runs but is filed under the first; each question names it.
  const answers = said.flatMap((message) =>
    blocksOf(message).flatMap(({ answerMessageId: id }) => (typeof id === "string" ? [id] : [])),
  );
  if (!answers.length) return false;
  const answered = await prisma.message.findMany({ where: { id: { in: answers } }, select });
  return answered.some(carriesOthersWords);
}

/** Whether someone other than the owner has written in the agent's own chat, which it still reads. */
export async function othersWroteToBot(
  prisma: Pick<PrismaClient, "message">,
  bot: { id: string; userId: string },
): Promise<boolean> {
  const message = await prisma.message.findFirst({
    where: {
      thread: { botId: bot.id },
      role: "user",
      authorUserId: { not: bot.userId },
      NOT: { authorUserId: null },
    },
    select: { id: true },
  });
  return message !== null;
}

/** What lets a kind of run use the server; `ticketId` is the task it works on. */
export type ServerAccessRun = { ticketId?: string };

/**
 * Whether this kind of run may use the server at all: the agent owner's own message typed in the
 * app, or a task they wrote themselves. Routines, webhooks, groups, chat apps, calls, API keys,
 * other agents, other people and tasks anyone else touched never may.
 */
export async function serverAccessRun(
  prisma: PrismaClient,
  run: AccessRun & { id: string; trigger: string },
  input: {
    botUserId: string;
    ownerStartedRun: boolean;
    /** A group, chat app or call. */
    outsideChat: boolean;
    sourceMessage: SentMessage | null | undefined;
    taskPrompt: string;
  },
): Promise<ServerAccessRun | undefined> {
  if (run.userId !== input.botUserId || input.outsideChat) return undefined;
  if (run.trigger === "user" || run.trigger === "follow_up") {
    const own =
      input.ownerStartedRun &&
      input.sourceMessage &&
      !carriesOthersWords(input.sourceMessage) &&
      !containsMeetingTranscript(input.taskPrompt);
    return own ? {} : undefined;
  }
  if (run.trigger !== "tickets") return undefined;
  const tickets = await ticketIdsOfWakes(prisma, run.spaceId, [
    { id: run.id, prompt: input.taskPrompt },
  ]);
  const ticketId = tickets.get(run.id);
  return ticketId && (await ownersTicket(prisma, run, ticketId)) ? { ticketId } : undefined;
}

/** Checked before each command: someone can change the task while its agent works on it. */
export async function ownersTicket(
  prisma: PrismaClient,
  run: AccessRun,
  ticketId: string,
): Promise<boolean> {
  const ticket = await prisma.ticket.findFirst({
    where: {
      id: ticketId,
      spaceId: run.spaceId,
      createdByUserId: run.userId,
      assigneeBotId: run.botId,
      ownerOnly: true,
    },
    select: { id: true },
  });
  return ticket !== null;
}
