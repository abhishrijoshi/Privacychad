import type { AllowAllKind } from "@rakazo/core";
import { isOwnerStartedRun } from "@rakazo/core";
import type { Run } from "@rakazo/db";
import { allowAllRefusal, allowAllStatus } from "@rakazo/db";
import {
  carriesOthersWords,
  othersJoinedRun,
  serverAccessRun,
} from "../computers/host/server-access.js";
import type { RunContext } from "../runs/assembly/run-context.js";
import { isDelegatedRun, loadRunOrigin } from "../runs/lifecycle/run-origin.js";

/** An effect Allow all let through, in place of a reviewer's verdict on it. */
export const ALLOW_ALL_DECISION = "allow_all";

/** Whether this run's person has Allow all on now for this agent. Asked again at every call, never kept. */
export async function allowAllActive({ deps, run }: RunContext): Promise<boolean> {
  return (await allowAllStatus(deps.prisma, run)).active;
}

/**
 * Whether a card may offer Allow all: only on a call it would let through, in a run the person
 * started themselves, where they may start it.
 */
export async function offersAllowAll(ctx: RunContext, kind: AllowAllKind): Promise<boolean> {
  return (
    kind === "covered" &&
    !ctx.state.injectionSource &&
    !(await allowAllRefusal(ctx.deps.prisma, ctx.run)) &&
    (await startedByItsPerson(ctx))
  );
}

/**
 * Whether the person this run acts for started it themselves, and nobody else has a say in it:
 * what they typed in the app to their own agent, a task only they wrote, their own routine on its
 * schedule, or work their agent handed itself from one of those. Never a webhook, mail, a chat app,
 * a call, an API key, another agent's message, or a chat someone else has written in. Read from the
 * database at each call, since someone can join while the run works.
 */
export async function startedByItsPerson(ctx: RunContext): Promise<boolean> {
  const { deps, run, bot, source } = ctx;
  const { prisma } = deps;
  if (run.userId !== bot.userId || source.messagingChannelRun || source.voiceCall) return false;
  // Follow delegated work back to the run that a person can have started.
  const started = isDelegatedRun(run.trigger) ? await loadRunOrigin(prisma, run) : run;
  if (!started || !(await startedFromOwnWords(ctx, started))) return false;
  for (const { id } of started.id === run.id ? [run] : [run, started]) {
    if (await othersSteeredRun(ctx, id)) return false;
  }
  return (
    !(await othersWroteInChat(ctx, started.threadId)) &&
    !(await othersAgentInGroup(ctx, started.threadId))
  );
}

type StartedRun = Pick<
  Run,
  | "id"
  | "trigger"
  | "taskId"
  | "threadId"
  | "sourceMessageId"
  | "routineId"
  | "userId"
  | "spaceId"
  | "botId"
>;

async function startedFromOwnWords(ctx: RunContext, started: StartedRun): Promise<boolean> {
  const { prisma } = ctx.deps;
  const { userId, spaceId, botId } = started;
  if (started.trigger === "routine") {
    if (!started.routineId) return false;
    // What a watch read is part of its run's task, so such a run is not only the person's words.
    const routine = await prisma.routine.findFirst({
      where: { id: started.routineId, userId, spaceId, botId },
      select: { watch: true },
    });
    return routine !== null && routine.watch === null;
  }
  const [message, task] = await Promise.all([
    started.sourceMessageId
      ? prisma.message.findUnique({
          where: { id: started.sourceMessageId },
          select: { role: true, authorUserId: true, clientNonce: true, blocks: true },
        })
      : null,
    prisma.task.findUnique({ where: { id: started.taskId }, select: { prompt: true } }),
  ]);
  const typed = message?.role === "user" && message.authorUserId === userId;
  const own = await serverAccessRun(prisma, started, {
    botUserId: ctx.bot.userId,
    ownerStartedRun: typed && isOwnerStartedRun(started.trigger, true),
    outsideChat: false,
    sourceMessage: message,
    taskPrompt: task?.prompt ?? "",
  });
  return own !== undefined;
}

/** Whether anything that reached the run after it began was more than its person typing. */
async function othersSteeredRun(ctx: RunContext, runId: string): Promise<boolean> {
  const { prisma } = ctx.deps;
  const joined = await prisma.steeringMessage.findMany({
    where: { runId, claimedAt: { not: null } },
    select: {
      originTrigger: true,
      message: { select: { role: true, authorUserId: true, clientNonce: true, blocks: true } },
    },
  });
  return (
    joined.some(
      ({ originTrigger, message }) =>
        originTrigger !== null ||
        message.role !== "user" ||
        message.authorUserId !== ctx.run.userId ||
        carriesOthersWords(message),
    ) || othersJoinedRun(prisma, runId)
  );
}

async function othersWroteInChat(ctx: RunContext, threadId: string): Promise<boolean> {
  const message = await ctx.deps.prisma.message.findFirst({
    where: {
      threadId,
      role: "user",
      authorUserId: { not: ctx.run.userId },
      NOT: { authorUserId: null },
    },
    select: { id: true },
  });
  return message !== null;
}

/** Whether a group holds an agent of someone else, whose words this run reads as the chat's. */
async function othersAgentInGroup(ctx: RunContext, threadId: string): Promise<boolean> {
  const member = await ctx.deps.prisma.chatGroupMember.findFirst({
    where: { group: { thread: { id: threadId } }, bot: { userId: { not: ctx.run.userId } } },
    select: { id: true },
  });
  return member !== null;
}
