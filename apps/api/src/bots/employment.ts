import { routineJobKey, routineWakeupJob } from "@rakazo/adapter-kit";
import {
  EMPLOYEE_MADE,
  EMPLOYEE_REST_MINUTES,
  EMPLOYEE_REVIEW,
  EMPLOYEE_REVIEW_EVERY_MS,
  EMPLOYEE_TAKEN,
  EMPLOYEE_WORK,
  employeeNotes,
  employeePlan,
  employeeRoutines,
  employeeStartTime,
  othersWroteToBot,
  restoreTakenRoutines,
  stopThreadRuns,
  userTimeZone,
} from "@rakazo/adapters";
import type { Actor, BotEmployment } from "@rakazo/contracts";
import { ACTIVE_RUN_STATUSES, ClientError } from "@rakazo/core";
import { allowAllRefusal, IsolationError, isUniqueViolation } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";
import { resumeRoutinesAfterRestore } from "../routines/routine-resume.js";

const SESSIONS = [EMPLOYEE_WORK, EMPLOYEE_REVIEW];
/** What it runs on its own beside its sessions. */
const OWN_ROUTINES = [EMPLOYEE_MADE, EMPLOYEE_TAKEN];
/** Sessions shown as what it did lately. */
const ACTIVITY_SHOWN = 20;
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
  const notes = employeeNotes(employment.log);
  return {
    goal: employment.goal,
    nonstop: employment.nonstop,
    state,
    sessions,
    nextSessionAt: state === "resting" ? (work?.nextRunAt?.toISOString() ?? null) : null,
    lastNote: notes.at(-1)?.done ?? notes.at(-1)?.note ?? null,
    plan: employeePlan(employment.plan)?.items ?? [],
    activity: notes
      .slice(-ACTIVITY_SHOWN)
      .reverse()
      .map(({ at, done, note }) => ({ at, done: done ?? note })),
  };
}

async function saved(deps: RouterDeps, actor: Actor, botId: string): Promise<BotEmployment> {
  await deps.events.publishSpaceChange?.(actor.spaceId, "routines");
  const employment = await readEmployment(deps, actor, botId);
  if (!employment) throw new ClientError("CONFLICT", "Employee mode is off for this agent.");
  return employment;
}

/** Every open chat list marks, or stops marking, the agent as an employee. */
async function showInLists(deps: RouterDeps, actor: Actor, botId: string) {
  const thread = await deps.prisma.thread.findUnique({
    where: { botId },
    select: { id: true, bot: { select: { name: true, description: true } } },
  });
  if (!thread?.bot) return;
  await deps.events
    .append({
      spaceId: actor.spaceId,
      threadId: thread.id,
      botId,
      type: "bot.updated",
      payload: { botId, ...thread.bot },
    })
    // Saved already; the lists show it at their next read.
    .catch((error) => getLogger().warn("employee mode signal", error));
}

/** The person just accepted the warning; each turning on asks for it again. */
export async function startEmployment(
  deps: RouterDeps,
  actor: Actor,
  { botId, goal, nonstop = false }: { botId: string; goal: string; nonstop?: boolean },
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
          nonstop,
          acceptedAt: now,
          summaryAt: now,
        },
      });
      await tx.routine.deleteMany({ where: { botId, role: { in: SESSIONS } } });
      for (const routine of employeeRoutines(goal, now, nonstop)) {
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
  await showInLists(deps, actor, botId);
  return saved(deps, actor, botId);
}

export async function setEmploymentGoal(
  deps: RouterDeps,
  actor: Actor,
  { botId, goal }: { botId: string; goal: string },
): Promise<BotEmployment> {
  await ownEmployment(deps, actor, botId);
  await deps.prisma.$transaction(async (tx) => {
    const { nonstop } = await tx.botEmployment.update({
      where: { botId },
      data: { goal, stalled: 0 },
      select: { nonstop: true },
    });
    for (const { role, prompt } of employeeRoutines(goal, new Date(), nonstop))
      await tx.routine.updateMany({ where: { botId, role }, data: { prompt } });
  });
  return saved(deps, actor, botId);
}

/** Day and night, or with an hour of rest and quiet nights; its next session follows at once. */
export async function setEmploymentPace(
  deps: RouterDeps,
  actor: Actor,
  { botId, nonstop }: { botId: string; nonstop: boolean },
): Promise<BotEmployment> {
  await ownEmployment(deps, actor, botId);
  const now = new Date();
  await deps.prisma.$transaction(async (tx) => {
    const { goal } = await tx.botEmployment.update({
      where: { botId },
      data: { nonstop },
      select: { goal: true },
    });
    for (const { role, prompt, crons } of employeeRoutines(goal, now, nonstop)) {
      const routine = await tx.routine.findFirst({
        where: { botId, role },
        select: { id: true, active: true, nextRunAt: true, timezone: true },
      });
      if (!routine) continue;
      const soon = new Date(now.getTime() + EMPLOYEE_REST_MINUTES.min * 60_000);
      const due = routine.nextRunAt;
      const nextRunAt =
        !routine.active || !due
          ? due
          : nonstop && role === EMPLOYEE_WORK && due > soon
            ? soon
            : employeeStartTime(due, routine.timezone, { nonstop });
      await tx.routine.update({ where: { id: routine.id }, data: { prompt, crons, nextRunAt } });
      if (nextRunAt && nextRunAt.getTime() !== due?.getTime())
        await deps.jobs.enqueueIn(tx, routineWakeupJob(routine.id, nextRunAt));
    }
  });
  return saved(deps, actor, botId);
}

/** Ends what its sessions and their routines are doing now. */
async function stopSessions(deps: RouterDeps, actor: Actor, botId: string) {
  const runs = await deps.prisma.run.findMany({
    where: {
      botId,
      routine: { role: { in: [...SESSIONS, ...OWN_ROUTINES] } },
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
        where: { botId, role: { in: OWN_ROUTINES }, active: true },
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
    const { nonstop } = await tx.botEmployment.update({
      where: { botId },
      data: { pausedAt: null, stalled: 0 },
      select: { nonstop: true },
    });
    const sessions = await tx.routine.findMany({
      where: { botId, role: { in: SESSIONS }, active: false },
      select: { id: true, role: true, timezone: true },
    });
    for (const { id, role, timezone } of sessions) {
      const nextRunAt = employeeStartTime(
        role === EMPLOYEE_WORK ? now : new Date(now.getTime() + EMPLOYEE_REVIEW_EVERY_MS),
        timezone,
        { nonstop },
      );
      await tx.routine.update({ where: { id }, data: { active: true, nextRunAt } });
      await deps.jobs.enqueueIn(tx, routineWakeupJob(id, nextRunAt));
    }
  });
  await resumeRoutinesAfterRestore(deps, actor.userId, [botId]);
  return saved(deps, actor, botId);
}

/**
 * Turns it off: sessions end at once, the routines it made stay, paused, and the person's own that
 * it changed are as they were.
 */
export async function stopEmployment(deps: RouterDeps, actor: Actor, botId: string) {
  await ownBot(deps, actor, botId);
  const ended = await deps.prisma.$transaction(async (tx) => {
    const routines = await tx.routine.findMany({
      where: { botId, role: { in: [...SESSIONS, EMPLOYEE_MADE] } },
      select: { id: true },
    });
    const employment = await tx.botEmployment.findUnique({ where: { botId } });
    await tx.botEmployment.deleteMany({ where: { botId, userId: actor.userId } });
    await restoreTakenRoutines(deps, tx, botId, employment?.takenOver);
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
  await showInLists(deps, actor, botId);
  return { ok: true as const };
}
