import { randomInt } from "node:crypto";
import type { JobPublisher } from "@rakazo/adapter-kit";
import { routineWakeupJob } from "@rakazo/adapter-kit";
import { EMPLOYEE_MESSAGES_PER_DAY } from "@rakazo/contracts";
import { containsSecret, reachesPeople } from "@rakazo/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@rakazo/db";
import { allowAllRefusal } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { z } from "zod";
import { ALLOW_ALL_DECISION } from "../../approvals/allow-all.js";
import type { RunContext } from "../../runs/assembly/run-context.js";
import { isSubagentToolExecution } from "../../runs/lifecycle/run-effects.js";
import { isDelegatedRun, loadRunOrigin } from "../../runs/lifecycle/run-origin.js";
import type { ToolCall } from "../../runs/tools/run-tool-gate.js";
import {
  employeeReviewPrompt,
  employeeSessionNote,
  employeeWorkPrompt,
} from "./employee.prompt.js";
import {
  EMPLOYEE_REPORT_TOOL,
  EMPLOYEE_REST_MINUTES,
  employeeReportArgs,
} from "./employee.tool-definition.js";

export const EMPLOYEE_WORK = "employee_work";
export const EMPLOYEE_REVIEW = "employee_review";
/** A routine the agent made for itself while employed: turning Employee mode off pauses it. */
export const EMPLOYEE_MADE = "employee_made";

const DAY_MS = 24 * 60 * 60_000;
const MINUTE_MS = 60_000;
export const EMPLOYEE_REVIEW_EVERY_MS = 6 * 60 * 60_000;
/** Sessions in a row without progress before its rests grow by themselves. */
const STALLED_AFTER = 3;
const NOTES_KEPT = 60;
/** Questions that may wait for the owner while sessions go on. */
const OPEN_QUESTIONS = 3;
/** The morning summary is due from 8:00 in the owner's time zone. */
const SUMMARY_AFTER_MIDNIGHT_MS = 8 * 60 * MINUTE_MS;
const MAX_EMPLOYEE_ROUTINES = 10;
const MIN_EMPLOYEE_ROUTINE_GAP_MS = 15 * MINUTE_MS;

const noteSchema = z.object({
  runId: z.string(),
  at: z.string(),
  progress: z.boolean(),
  note: z.string(),
});
const notesSchema = z.array(noteSchema).catch([]);
const reportSchema = employeeReportArgs.extend({ runId: z.string() }).nullable().catch(null);

export function employeeNotes(log: unknown) {
  return notesSchema.parse(log);
}

type SessionRun = { id: string; botId: string; userId: string; createdAt: Date };
type RoleRun = { routine?: { role: string | null } | null };

export const employeeWorkSession = (run: RoleRun) => run.routine?.role === EMPLOYEE_WORK;
export const employeeReviewSession = (run: RoleRun) => run.routine?.role === EMPLOYEE_REVIEW;

/** Only while the person who turned it on still owns the agent. */
const employedBy = (userId: string) =>
  ({
    userId,
    archivedAt: null,
    employment: { is: { userId, pausedAt: null } },
  }) satisfies Prisma.BotWhereInput;

/**
 * The two routines behind Employee mode. Their hourly and six-hourly schedules only catch a session
 * that never came to an end: each one that does sets the next (see `settleEmployeeSession`).
 */
export function employeeRoutines(goal: string, now: Date) {
  const minute = randomInt(60);
  return [
    {
      role: EMPLOYEE_WORK,
      name: "Employee mode",
      prompt: employeeWorkPrompt(goal),
      crons: [`${minute} * * * *`],
      nextRunAt: now,
    },
    {
      role: EMPLOYEE_REVIEW,
      name: "Employee mode review",
      prompt: employeeReviewPrompt(goal),
      crons: [`${minute} */6 * * *`],
      nextRunAt: new Date(now.getTime() + EMPLOYEE_REVIEW_EVERY_MS),
    },
  ];
}

/** Why this session may not start, if it may not: Employee mode is off, paused or someone else's. */
export async function employeeSessionEnded(
  prisma: PrismaClient,
  routine: { id: string; role: string | null; botId: string; userId: string },
): Promise<boolean> {
  if (routine.role !== EMPLOYEE_WORK && routine.role !== EMPLOYEE_REVIEW) return false;
  const employed = await prisma.bot.count({
    where: { id: routine.botId, ...employedBy(routine.userId) },
  });
  if (employed) return false;
  await prisma.routine.updateMany({
    where: { id: routine.id },
    data: { active: false, nextRunAt: null },
  });
  return true;
}

/**
 * A question to the owner holds up its own session, not the next ones, until too many wait. Then the
 * latest keep waiting and no session starts.
 */
export async function employeeWaitsAside(
  tx: Prisma.TransactionClient,
  routine: { id: string; role: string | null },
): Promise<boolean> {
  if (routine.role !== EMPLOYEE_WORK) return false;
  return (await openQuestions(tx, routine.id)) < OPEN_QUESTIONS;
}

const openQuestions = (client: Pick<Prisma.TransactionClient, "run">, routineId: string) =>
  client.run.count({ where: { routineId, status: "waiting_input" } });

const summaryDay = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(at.getTime() - SUMMARY_AFTER_MIDNIGHT_MS);

const summaryDue = (summaryAt: Date, at: Date, timeZone: string) =>
  summaryDay(summaryAt, timeZone) !== summaryDay(at, timeZone);

/** What this session is told beside its goal. */
export async function employeeNote(
  prisma: PrismaClient,
  run: SessionRun & RoleRun & { routineId: string | null },
): Promise<string | undefined> {
  if (!run.routineId || !(employeeWorkSession(run) || employeeReviewSession(run))) return undefined;
  const [employment, routine, waiting] = await Promise.all([
    prisma.botEmployment.findUnique({ where: { botId: run.botId } }),
    prisma.routine.findUnique({ where: { id: run.routineId }, select: { timezone: true } }),
    openQuestions(prisma, run.routineId),
  ]);
  if (!employment || !routine) return undefined;
  return employeeSessionNote({
    review: employeeReviewSession(run),
    notes: employeeNotes(employment.log),
    openQuestions: waiting,
    summaryDue: summaryDue(employment.summaryAt, run.createdAt, routine.timezone),
  });
}

/** `employee_report`: kept until the session ends, so a repeated call only replaces it. */
export async function runEmployeeReport(
  ctx: RunContext,
  call: Pick<ToolCall, "executionId" | "args" | "finish">,
) {
  if (!employeeWorkSession(ctx.run) || isSubagentToolExecution(call.executionId))
    return call.finish({ error: "Only an Employee mode session reports." });
  const parsed = employeeReportArgs.safeParse(call.args);
  if (!parsed.success)
    return call.finish({ error: parsed.error.issues.map(({ message }) => message).join("; ") });
  if (containsSecret(parsed.data.note, ctx.secrets))
    return call.finish({ error: "Write the note without secrets." });
  await ctx.deps.prisma.botEmployment.updateMany({
    where: { botId: ctx.run.botId, userId: ctx.run.userId },
    data: { report: { ...parsed.data, runId: ctx.runId } },
  });
  return call.finish({ ok: true });
}

/** Whether this session ends without a message: nothing important, and no summary is due. */
export async function employeeEndsQuietly(
  prisma: PrismaClient,
  run: SessionRun & RoleRun & { routineId: string | null },
) {
  if (!employeeWorkSession(run) || !run.routineId) return false;
  const [employment, routine] = await Promise.all([
    prisma.botEmployment.findUnique({ where: { botId: run.botId } }),
    prisma.routine.findUnique({ where: { id: run.routineId }, select: { timezone: true } }),
  ]);
  if (!employment || !routine) return true;
  const report = reportSchema.parse(employment.report);
  return !(
    (report?.runId === run.id && report.important) ||
    summaryDue(employment.summaryAt, run.createdAt, routine.timezone)
  );
}

function employeeRestMinutes(stalled: number, asked: number | undefined): number {
  const { min, max } = EMPLOYEE_REST_MINUTES;
  const slowed = stalled >= STALLED_AFTER ? 15 * 2 ** Math.min(stalled - STALLED_AFTER, 8) : min;
  return Math.min(max, Math.max(min, slowed, asked ?? min));
}

/** A work session ended: keep its note and set when the next one starts. */
export async function settleEmployeeSession(
  deps: {
    prisma: PrismaClient;
    jobs: JobPublisher;
    events: Pick<ThreadEvents, "publishSpaceChange">;
  },
  run: SessionRun & RoleRun & { routineId: string | null; spaceId: string },
  now = new Date(),
): Promise<void> {
  const { routineId } = run;
  if (!employeeWorkSession(run) || !routineId) return;
  try {
    await deps.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "botId" FROM bot_employments WHERE "botId" = ${run.botId} FOR UPDATE`;
      const [employment, routine] = await Promise.all([
        tx.botEmployment.findUnique({ where: { botId: run.botId } }),
        tx.routine.findUnique({ where: { id: routineId }, select: { timezone: true } }),
      ]);
      if (!employment || !routine || employment.userId !== run.userId) return;
      const own = reportSchema.parse(employment.report);
      const report = own?.runId === run.id ? own : null;
      const notes = employeeNotes(employment.log);
      const known = notes.some(({ runId }) => runId === run.id);
      const progress = report?.progress === true;
      const stalled = known ? employment.stalled : progress ? 0 : employment.stalled + 1;
      const note =
        report && !known
          ? [{ runId: run.id, at: now.toISOString(), progress, note: report.note }]
          : [];
      await tx.botEmployment.update({
        where: { botId: run.botId },
        data: {
          stalled,
          log: [...notes, ...note].slice(-NOTES_KEPT),
          ...(summaryDue(employment.summaryAt, run.createdAt, routine.timezone)
            ? { summaryAt: now }
            : {}),
        },
      });
      const nextRunAt = new Date(
        now.getTime() + employeeRestMinutes(stalled, report?.restMinutes) * MINUTE_MS,
      );
      const { count } = await tx.routine.updateMany({
        where: { id: routineId, active: true },
        data: { nextRunAt },
      });
      if (count) await deps.jobs.enqueueIn(tx, routineWakeupJob(routineId, nextRunAt));
    });
    await deps.events.publishSpaceChange?.(run.spaceId, "routines");
  } catch (error) {
    // The hourly schedule starts the next session.
    getLogger().error("employee session end", error);
  }
}

/** The routine this run comes from, through any helper, when Employee mode acts through it now. */
async function employeeRoutine(ctx: Pick<RunContext, "deps" | "run">) {
  const { prisma } = ctx.deps;
  const { run } = ctx;
  if (run.trigger !== "routine" && !isDelegatedRun(run.trigger)) return null;
  const started = isDelegatedRun(run.trigger) ? await loadRunOrigin(prisma, run) : run;
  if (started?.trigger !== "routine" || !started.routineId) return null;
  return prisma.routine.findFirst({
    where: {
      id: started.routineId,
      botId: run.botId,
      userId: run.userId,
      role: { in: [EMPLOYEE_WORK, EMPLOYEE_REVIEW, EMPLOYEE_MADE] },
      bot: employedBy(run.userId),
    },
    select: { id: true, role: true },
  });
}

/** Whether Employee mode lets this run act without asking. Asked again at every call, never kept. */
export async function employeeActs(ctx: Pick<RunContext, "deps" | "run">): Promise<boolean> {
  return (
    (await employeeRoutine(ctx)) !== null && !(await allowAllRefusal(ctx.deps.prisma, ctx.run))
  );
}

/** Whether it has sent what it may send in a day, so the next message asks. */
export async function employeeMessagesSpent(
  { deps, run }: Pick<RunContext, "deps" | "run">,
  decision: string,
): Promise<boolean> {
  const sent = await deps.prisma.externalEffect.findMany({
    where: {
      spaceId: run.spaceId,
      reviewDecision: decision,
      createdAt: { gt: new Date(Date.now() - DAY_MS) },
      run: { botId: run.botId },
    },
    select: { kind: true, batchActions: true },
  });
  const messages = sent.filter(({ kind, batchActions }) =>
    reachesPeople([kind, ...(batchActions ? [JSON.stringify(batchActions)] : [])]),
  );
  return messages.length >= EMPLOYEE_MESSAGES_PER_DAY;
}

/** What the approval gate asks of Employee mode for one call. `names` are all the call goes by. */
export async function employeeAtGate(
  ctx: Pick<RunContext, "deps" | "run">,
  call: { names: readonly string[]; gated: boolean; matters: boolean },
) {
  const sendsToPeople = call.gated && reachesPeople(call.names);
  const employee = (sendsToPeople || call.matters) && (await employeeActs(ctx));
  return {
    employee,
    sendsToPeople,
    messagesSpent:
      employee && sendsToPeople && (await employeeMessagesSpent(ctx, ALLOW_ALL_DECISION)),
  };
}

/** What a review may use: its own state, and nothing that brings in or sends out anything. */
const REVIEW_TOOLS: ReadonlySet<string> = new Set([
  "remember",
  "save_memory",
  "recall_memory",
  "skill_read",
  "skill_manage",
  "schedule_create",
  "schedule_list",
  "schedule_update",
  "scratchpad_add",
  "scratchpad_list",
  "scratchpad_update",
  "update_bot",
]);
/** A work session reaches its owner through its reply, and leaves its instructions to the review. */
const WORK_HIDDEN_TOOLS: ReadonlySet<string> = new Set(["message_user", "call_user", "update_bot"]);

/** Enforced at dispatch too: what a model is offered is no boundary. */
export function employeeToolAllowed(name: string, run: RoleRun): boolean {
  if (employeeReviewSession(run)) return REVIEW_TOOLS.has(name);
  if (employeeWorkSession(run)) return !WORK_HIDDEN_TOOLS.has(name);
  return name !== EMPLOYEE_REPORT_TOOL;
}

/** Limits on a routine an employee makes for itself, or null when the run is not an employee's. */
export async function employeeRoutineLimits(ctx: Pick<RunContext, "deps" | "run">) {
  if (!(await employeeRoutine(ctx))) return undefined;
  const made = await ctx.deps.prisma.routine.count({
    where: { botId: ctx.run.botId, role: EMPLOYEE_MADE },
  });
  return {
    role: EMPLOYEE_MADE,
    minGapMs: MIN_EMPLOYEE_ROUTINE_GAP_MS,
    full: made >= MAX_EMPLOYEE_ROUTINES,
  };
}
