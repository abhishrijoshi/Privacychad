import { routineJobKey, routineWakeupJob } from "@rakazo/adapter-kit";
import {
  EMPLOYEE_MADE,
  EMPLOYEE_REVIEW,
  EMPLOYEE_REVIEW_EVERY_MS,
  EMPLOYEE_WORK,
  employeeNotes,
  employeeRoutines,
  othersWroteToBot,
  stopThreadRuns,
  userTimeZone,
} from "@rakazo/adapters";
import type { Actor, BotEmployment } from "@rakazo/contracts";
import { ACTIVE_RUN_STATUSES, ClientError } from "@rakazo/core";
import { allowAllRefusal, IsolationError, isUniqueViolation } from "@rakazo/db";
import type { RouterDeps } from "../router.js";
import { resumeRoutinesAfterRestore } from "../routines/routine-resume.js";

const SESSIONS = [EMPLOYEE_WORK, EMPLOYEE_REVIEW];
const DAY_MS = 24 * 60 * 60_000;

/** The person's own agent. Employee mode acts as its owner, so nobody else sees or changes it. */
async function ownBot(deps: RouterDeps, actor: Actor, botId: string) {
  const bot = await deps.prisma.bot.findFirst({
    where: { id: botId, spaceId: actor.spaceId, userId: actor.userId, archivedAt: null },
    select: { id: true, userId: true },
  });
  if (!bot) throw new IsolationError();
  return bot;
}

async function ownEmployment(deps: RouterDeps, actor: Actor, botId: string) {
  await ownBot(deps, actor, botId);
  const employment = await deps.prisma.botEmployment.findUnique({ where: { botId } });
  if (employment?.userId !== actor.userId)
    throw new ClientError("CONFLICT", "Employee mode is off for this agent.");
  return employment;
}

export async function readEmployment(
  deps: RouterDeps,
  actor: Actor,
  botId: string,
): Promise<BotEmployment | null> {
  await ownBot(deps, actor, botId);
  const employment = await deps.prisma.botEmployment.findUnique({ where: { botId } });
  if (employment?.userId !== actor.userId) return null;
  const work = await deps.prisma.routine.findFirst({
    where: { botId, role: EMPLOYEE_WORK },
    select: { id: true, active: true, nextRunAt: true },
  });
  const [sessions, working] = work
    ? await Promise.all([
        deps.prisma.run.count({
          where: { routineId: work.id, createdAt: { gt: new Date(Date.now() - DAY_MS) } },
        }),
        deps.prisma.run.count({
          where: {
            routine: { botId, role: { in: SESSIONS } },
            status: { in: ACTIVE_RUN_STATUSES.filter((status) => status !== "waiting_input") },
          },
        }),
      ])
    : [0, 0];
  const state = employment.pausedAt
    ? "paused"
    : !work?.active
      ? "failed"
      : working
        ? "working"
        : "resting";
  return {
    goal: employment.goal,
    state,
    sessions,
    nextSessionAt: state === "resting" ? (work?.nextRunAt?.toISOString() ?? null) : null,
    lastNote: employeeNotes(employment.log).at(-1)?.note ?? null,
  };
}

async function saved(deps: RouterDeps, actor: Actor, botId: string): Promise<BotEmployment> {
  await deps.events.publishSpaceChange?.(actor.spaceId, "routines");
  const employment = await readEmployment(deps, actor, botId);
  if (!employment) throw new ClientError("CONFLICT", "Employee mode is off for this agent.");
  return employment;
}

/** The person just accepted the warning; each turning on asks for it again. */
export async function startEmployment(
  deps: RouterDeps,
  actor: Actor,
  { botId, goal }: { botId: string; goal: string },
): Promise<BotEmployment> {
  const bot = await ownBot(deps, actor, botId);
  const refused = await allowAllRefusal(deps.prisma, actor, "Employee mode");
  if (refused) throw refused;
  if (await othersWroteToBot(deps.prisma, bot))
    throw new ClientError(
      "BAD_REQUEST",
      "Someone else has written in this agent's chat, which it still reads. Clear the chat first, or use a new agent.",
    );
  const timezone = await userTimeZone(deps.prisma, actor.userId);
  const now = new Date();
  try {
    await deps.prisma.$transaction(async (tx) => {
      // What a former owner left behind.
      await tx.botEmployment.deleteMany({ where: { botId, NOT: { userId: actor.userId } } });
      await tx.botEmployment.create({
        data: {
          botId,
          spaceId: actor.spaceId,
          userId: actor.userId,
          goal,
          acceptedAt: now,
          summaryAt: now,
        },
      });
      await tx.routine.deleteMany({ where: { botId, role: { in: SESSIONS } } });
      for (const routine of employeeRoutines(goal, now)) {
        const { id } = await tx.routine.create({
          data: {
            ...routine,
            botId,
            spaceId: actor.spaceId,
            userId: actor.userId,
            timezone,
            active: true,
            sendToMessagingApp: true,
          },
          select: { id: true },
        });
        await deps.jobs.enqueueIn(tx, routineWakeupJob(id, routine.nextRunAt));
      }
    });
  } catch (error) {
    if (isUniqueViolation(error))
      throw new ClientError("CONFLICT", "Employee mode is already on for this agent.");
    throw error;
  }
  return saved(deps, actor, botId);
}

export async function setEmploymentGoal(
  deps: RouterDeps,
  actor: Actor,
  { botId, goal }: { botId: string; goal: string },
): Promise<BotEmployment> {
  await ownEmployment(deps, actor, botId);
  await deps.prisma.$transaction(async (tx) => {
    await tx.botEmployment.update({ where: { botId }, data: { goal, stalled: 0 } });
    for (const { role, prompt } of employeeRoutines(goal, new Date()))
      await tx.routine.updateMany({ where: { botId, role }, data: { prompt } });
  });
  return saved(deps, actor, botId);
}

/** Ends what its sessions and their routines are doing now. */
async function stopSessions(deps: RouterDeps, actor: Actor, botId: string) {
  const runs = await deps.prisma.run.findMany({
    where: {
      botId,
      routine: { role: { in: [...SESSIONS, EMPLOYEE_MADE] } },
      status: { in: [...ACTIVE_RUN_STATUSES] },
    },
    select: { id: true, routineId: true, threadId: true },
  });
  for (const { id, routineId, threadId } of runs)
    if (routineId)
      await stopThreadRuns(deps, actor, { kind: "bot", botId, threadId }, { routineId, runId: id });
}

export async function pauseEmployment(
  deps: RouterDeps,
  actor: Actor,
  { botId, paused }: { botId: string; paused: boolean },
): Promise<BotEmployment> {
  await ownEmployment(deps, actor, botId);
  const now = new Date();
  if (paused) {
    await deps.prisma.$transaction(async (tx) => {
      await tx.botEmployment.update({ where: { botId }, data: { pausedAt: now } });
      await tx.routine.updateMany({
        where: { botId, role: EMPLOYEE_MADE, active: true },
        data: { active: false, nextRunAt: null, resumeOnRestore: true },
      });
      await tx.routine.updateMany({
        where: { botId, role: { in: SESSIONS } },
        data: { active: false, nextRunAt: null },
      });
    });
    await stopSessions(deps, actor, botId);
    return saved(deps, actor, botId);
  }
  await deps.prisma.$transaction(async (tx) => {
    await tx.botEmployment.update({ where: { botId }, data: { pausedAt: null, stalled: 0 } });
    const sessions = await tx.routine.findMany({
      where: { botId, role: { in: SESSIONS }, active: false },
      select: { id: true, role: true },
    });
    for (const { id, role } of sessions) {
      const nextRunAt =
        role === EMPLOYEE_WORK ? now : new Date(now.getTime() + EMPLOYEE_REVIEW_EVERY_MS);
      await tx.routine.update({ where: { id }, data: { active: true, nextRunAt } });
      await deps.jobs.enqueueIn(tx, routineWakeupJob(id, nextRunAt));
    }
  });
  await resumeRoutinesAfterRestore(deps, actor.userId, [botId]);
  return saved(deps, actor, botId);
}

/** Turns it off: sessions end at once, and the routines it made stay, paused. */
export async function stopEmployment(deps: RouterDeps, actor: Actor, botId: string) {
  await ownBot(deps, actor, botId);
  const ended = await deps.prisma.$transaction(async (tx) => {
    const routines = await tx.routine.findMany({
      where: { botId, role: { in: [...SESSIONS, EMPLOYEE_MADE] } },
      select: { id: true },
    });
    await tx.botEmployment.deleteMany({ where: { botId, userId: actor.userId } });
    await tx.routine.updateMany({
      where: { botId, role: { in: [...SESSIONS, EMPLOYEE_MADE] } },
      data: { active: false, nextRunAt: null, resumeOnRestore: false },
    });
    return routines;
  });
  await stopSessions(deps, actor, botId);
  await deps.prisma.$transaction(async (tx) => {
    await tx.routine.deleteMany({ where: { botId, role: { in: SESSIONS } } });
    // From now on they are the person's own, and a next Employee mode counts afresh.
    await tx.routine.updateMany({ where: { botId, role: EMPLOYEE_MADE }, data: { role: null } });
  });
  for (const { id } of ended) await deps.jobs.cancel(routineJobKey(id));
  await deps.events.publishSpaceChange?.(actor.spaceId, "routines");
  return { ok: true as const };
}
