import type { JobPublisher } from "@rakazo/adapter-kit";
import { routineJobKey, routineWakeupJob } from "@rakazo/adapter-kit";
import { EMPLOYEE_MESSAGES_PER_DAY } from "@rakazo/contracts";
import {
  containsSecret,
  isOneShotRoutineCrons,
  nextCronDateAcross,
  reachesPeople,
} from "@rakazo/core";
import type { Prisma, PrismaClient, ThreadEvents } from "@rakazo/db";
import { allowAllRefusal, runAsSystem } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { z } from "zod";
import { ALLOW_ALL_DECISION } from "../../approvals/allow-all.js";
import { INJECTION_DETECTED } from "../../privacy/injection-detected.js";
import type { RunContext } from "../../runs/assembly/run-context.js";
import { isSubagentToolExecution } from "../../runs/lifecycle/run-effects.js";
import { isDelegatedRun, loadRunOrigin } from "../../runs/lifecycle/run-origin.js";
import type { ToolCall } from "../../runs/tools/run-tool-gate.js";
import {
  EMPLOYEE_NEEDS_PLAN,
  employeeKeepWorking,
  employeeReviewPrompt,
  employeeSessionNote,
  employeeWorkPrompt,
} from "./employee.prompt.js";
import {
  EMPLOYEE_PLAN_TOOL,
  EMPLOYEE_REPORT_TOOL,
  EMPLOYEE_REST_MINUTES,
  employeePlanArgs,
  employeeReportArgs,
} from "./employee.tool-definition.js";
import {
  EMPLOYEE_CALM_REST_MINUTES,
  employeeHeldUntil,
  employeeMinute,
  employeeReviewCrons,
  employeeStartTime,
  employeeWorkCrons,
} from "./employee-pace.js";
import { changedPlan, employeePlan, employeeRestMinutes, openWork } from "./employee-plan.js";

export const EMPLOYEE_WORK = "employee_work";
export const EMPLOYEE_REVIEW = "employee_review";
/** A routine the agent made for itself while employed: turning Employee mode off pauses it. */
export const EMPLOYEE_MADE = "employee_made";
/** The owner's own routine, changed by the employed agent: turning Employee mode off puts it back. */
export const EMPLOYEE_TAKEN = "employee_taken";

const DAY_MS = 24 * 60 * 60_000;
const MINUTE_MS = 60_000;
export const EMPLOYEE_REVIEW_EVERY_MS = 6 * 60 * 60_000;
/** A session that ends sooner, with work left in its plan, is sent back once. */
const SHORT_SESSION_MS = 15 * MINUTE_MS;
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
  done: z.string().optional(),
});
const notesSchema = z.array(noteSchema).catch([]);
const reportSchema = employeeReportArgs
  .partial({ done: true })
  .extend({ runId: z.string() })
  .nullable()
  .catch(null);
/** In place of a report: the session was sent back to work, with what it had reported by then. */
const sentBackSchema = z
  .object({
    runId: z.string(),
    sentBack: z.literal(true),
    refused: employeeReportArgs.partial({ done: true }).optional(),
  })
  .nullable()
  .catch(null);

/** What this session reported last. One that ended after being sent back still did its work. */
function sessionReport(stored: unknown, runId: string) {
  const report = reportSchema.parse(stored ?? null);
  if (report?.runId === runId) return report;
  const back = sentBackSchema.parse(stored ?? null);
  return back?.runId === runId ? back.refused : undefined;
}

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
 * The two routines behind Employee mode. A session that ends sets the next (see
 * `settleEmployeeSession`); their schedules only follow one that did not, such as one that waits
 * for the owner's answer.
 */
export function employeeRoutines(goal: string, now: Date, nonstop: boolean) {
  const minute = employeeMinute([]);
  const pace = { nonstop };
  return [
    {
      role: EMPLOYEE_WORK,
      name: "Employee mode",
      prompt: employeeWorkPrompt(goal, nonstop),
      crons: employeeWorkCrons(minute, pace),
      nextRunAt: now,
    },
    {
      role: EMPLOYEE_REVIEW,
      name: "Employee mode review",
      prompt: employeeReviewPrompt(goal, nonstop),
      crons: employeeReviewCrons(minute, pace),
      nextRunAt: new Date(now.getTime() + EMPLOYEE_REVIEW_EVERY_MS),
    },
  ];
}

/**
 * Whether this session may not start: Employee mode is off, paused or someone else's, or it is
 * night or too soon at the calm pace, and then the session is set for later.
 */
export async function employeeSessionHeld(
  { prisma, jobs }: { prisma: PrismaClient; jobs: JobPublisher },
  routine: {
    id: string;
    role: string | null;
    botId: string;
    userId: string;
    timezone: string;
    crons: string[];
    nextRunAt: Date | null;
  },
  now = new Date(),
): Promise<boolean> {
  if (routine.role !== EMPLOYEE_WORK && routine.role !== EMPLOYEE_REVIEW) return false;
  const employed = await prisma.bot.count({
    where: { id: routine.botId, ...employedBy(routine.userId) },
  });
  if (employed) {
    // The saved text follows the app's version, so an update reaches agents already employed.
    const employment = await prisma.botEmployment.findUnique({
      where: { botId: routine.botId },
      select: { goal: true, nonstop: true, plan: true },
    });
    if (!employment) return false;
    const work = routine.role === EMPLOYEE_WORK;
    const text = work ? employeeWorkPrompt : employeeReviewPrompt;
    const crons = (work ? employeeWorkCrons : employeeReviewCrons)(
      employeeMinute(routine.crons),
      employment,
    );
    await prisma.routine.updateMany({
      where: { id: routine.id },
      data: { prompt: text(employment.goal, employment.nonstop), crons },
    });
    // Its owner just turned it on: the first session makes the plan at once, whatever the time.
    if (work && !employeePlan(employment.plan) && !(await sessionsBefore(prisma, routine.id)))
      return false;
    const until = employeeHeldUntil({
      pace: employment,
      timezone: routine.timezone,
      now,
      lastEndedAt: work ? await lastSessionEnd(prisma, routine.id) : null,
    });
    if (!until) return false;
    // A review moves to its own next time, so the morning does not bring two.
    const nextRunAt = work ? until : (nextCronDateAcross(crons, now, routine.timezone) ?? until);
    const { count } = await prisma.routine.updateMany({
      where: { id: routine.id, active: true, nextRunAt: routine.nextRunAt },
      data: { nextRunAt },
    });
    if (count) await jobs.enqueue(routineWakeupJob(routine.id, nextRunAt));
    return true;
  }
  await prisma.routine.updateMany({
    where: { id: routine.id },
    data: { active: false, nextRunAt: null },
  });
  return true;
}

const sessionsBefore = (prisma: PrismaClient, routineId: string) =>
  prisma.run.count({ where: { routineId } });

/** When the latest work session ended or began to wait for its owner; null while one works. */
async function lastSessionEnd(prisma: PrismaClient, routineId: string): Promise<Date | null> {
  const last = await prisma.run.findFirst({
    where: { routineId, status: { not: "cancelled" } },
    orderBy: { createdAt: "desc" },
    select: { status: true, completedAt: true, updatedAt: true },
  });
  if (last?.status === "waiting_input") return last.updatedAt;
  return last?.completedAt ?? null;
}

/** Whether a failed session is tried again only in the morning. */
export async function employeeRestsNow(
  prisma: PrismaClient,
  routine: { role: string | null; botId: string; timezone: string },
  now = new Date(),
): Promise<boolean> {
  if (routine.role !== EMPLOYEE_WORK && routine.role !== EMPLOYEE_REVIEW) return false;
  const employment = await prisma.botEmployment.findUnique({
    where: { botId: routine.botId },
    select: { nonstop: true },
  });
  return !!employment && employeeStartTime(now, routine.timezone, employment) > now;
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
  const plan = employeePlan(employment.plan);
  const review = employeeReviewSession(run);
  return employeeSessionNote({
    review,
    nonstop: employment.nonstop,
    firstReview:
      review &&
      plan !== null &&
      (await prisma.run.count({
        where: {
          routineId: run.routineId,
          status: "completed",
          createdAt: { gt: new Date(plan.at) },
        },
      })) === 0,
    plan: plan?.items ?? [],
    notes: employeeNotes(employment.log),
    openQuestions: waiting,
    summaryDue: summaryDue(employment.summaryAt, run.createdAt, routine.timezone),
  });
}

/** `employee_plan`: its work sessions and reviews keep the plan; the first session writes it. */
export async function runEmployeePlan(
  ctx: RunContext,
  call: Pick<ToolCall, "executionId" | "args" | "finish">,
) {
  const { run } = ctx;
  const review = employeeReviewSession(run);
  if (!(employeeWorkSession(run) || review) || isSubagentToolExecution(call.executionId))
    return call.finish({ error: "Only an Employee mode session keeps the plan." });
  const parsed = employeePlanArgs.safeParse(call.args);
  if (!parsed.success)
    return call.finish({ error: parsed.error.issues.map(({ message }) => message).join("; ") });
  if (containsSecret(JSON.stringify(parsed.data), ctx.secrets))
    return call.finish({ error: "Write the plan without secrets." });
  const now = new Date();
  const result = await ctx.deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "botId" FROM bot_employments WHERE "botId" = ${run.botId} FOR UPDATE`;
    const employment = await tx.botEmployment.findUnique({ where: { botId: run.botId } });
    if (employment?.userId !== run.userId) return { error: "Employee mode is off." };
    const plan = employeePlan(employment.plan);
    if (!parsed.data.items.length) return { items: plan?.items ?? [] };
    if (!plan && review) return { error: "The next work session writes the first plan." };
    const changed = changedPlan(plan, parsed.data.items, { id: run.id, now });
    if ("error" in changed) return changed;
    await tx.botEmployment.update({
      where: { botId: run.botId },
      data: { plan: changed.plan },
    });
    // The next session was set when there was less to do.
    if (review && openWork(changed.plan, now).length) {
      const work = await tx.routine.findFirst({
        where: { botId: run.botId, role: EMPLOYEE_WORK, active: true },
        select: { id: true, nextRunAt: true, timezone: true },
      });
      const rest = employment.nonstop ? EMPLOYEE_REST_MINUTES.min : EMPLOYEE_CALM_REST_MINUTES;
      const soon = employeeStartTime(
        new Date(now.getTime() + rest * MINUTE_MS),
        work?.timezone ?? "UTC",
        employment,
      );
      if (work?.nextRunAt && work.nextRunAt > soon) {
        await tx.routine.update({ where: { id: work.id }, data: { nextRunAt: soon } });
        await ctx.deps.jobs.enqueueIn(tx, routineWakeupJob(work.id, soon));
      }
    }
    return { items: changed.plan.items };
  });
  if ("error" in result) return call.finish(result);
  if (parsed.data.items.length) await ctx.deps.events.publishSpaceChange?.(run.spaceId, "routines");
  return call.finish({
    ok: true,
    minutesWorked: Math.round((now.getTime() - run.createdAt.getTime()) / MINUTE_MS),
    plan: result.items,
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
  if (containsSecret(`${parsed.data.done}\n${parsed.data.note}`, ctx.secrets))
    return call.finish({ error: "Write the report without secrets." });
  const employment = await ctx.deps.prisma.botEmployment.findUnique({
    where: { botId: ctx.run.botId },
    select: { plan: true, report: true, nonstop: true },
  });
  const plan = employeePlan(employment?.plan);
  const now = new Date();
  const worked = now.getTime() - ctx.run.createdAt.getTime();
  const open = openWork(plan, now);
  const early =
    !plan ||
    (plan.runId !== ctx.runId &&
      open.length > 0 &&
      (!parsed.data.progress || worked < SHORT_SESSION_MS)) ||
    // Nonstop, an employee without open work finds some; that everything waits is no reason to stop.
    (employment?.nonstop === true && plan.runId !== ctx.runId && open.length === 0);
  const own = (report: { runId: string } | null) => report?.runId === ctx.runId;
  // Once: a session that has nothing it can do after all still ends.
  if (
    early &&
    !own(sentBackSchema.parse(employment?.report)) &&
    !own(reportSchema.parse(employment?.report))
  ) {
    await ctx.deps.prisma.botEmployment.updateMany({
      where: { botId: ctx.run.botId, userId: ctx.run.userId },
      data: { report: { runId: ctx.runId, sentBack: true, refused: parsed.data } },
    });
    return call.finish({
      error: plan ? employeeKeepWorking(Math.round(worked / MINUTE_MS), open) : EMPLOYEE_NEEDS_PLAN,
    });
  }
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
  return !(
    sessionReport(employment.report, run.id)?.important ||
    employeePlan(employment.plan)?.runId === run.id ||
    summaryDue(employment.summaryAt, run.createdAt, routine.timezone)
  );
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
    // What a suspicious page kept this session from doing, the next one can do right away.
    const blocked = await runAsSystem("see whether an employee session was held back", () =>
      deps.prisma.auditEvent.count({
        where: { createdAt: { gte: run.createdAt }, runId: run.id, action: INJECTION_DETECTED },
      }),
    );
    await deps.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "botId" FROM bot_employments WHERE "botId" = ${run.botId} FOR UPDATE`;
      const [employment, routine] = await Promise.all([
        tx.botEmployment.findUnique({ where: { botId: run.botId } }),
        tx.routine.findUnique({ where: { id: routineId }, select: { timezone: true } }),
      ]);
      if (!employment || !routine || employment.userId !== run.userId) return;
      const report = sessionReport(employment.report, run.id);
      const notes = employeeNotes(employment.log);
      const known = notes.some(({ runId }) => runId === run.id);
      const progress = report?.progress === true;
      const stalled = known ? employment.stalled : progress ? 0 : employment.stalled + 1;
      const note =
        report && !known
          ? [
              {
                runId: run.id,
                at: now.toISOString(),
                progress,
                note: report.note,
                ...(report.done ? { done: report.done } : {}),
              },
            ]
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
      const plan = employeePlan(employment.plan);
      const rest = employment.nonstop
        ? employeeRestMinutes({
            stalled,
            asked: report?.restMinutes,
            blocked: blocked > 0,
            plan,
            now,
          })
        : EMPLOYEE_CALM_REST_MINUTES;
      const nextRunAt = employeeStartTime(
        new Date(now.getTime() + rest * MINUTE_MS),
        routine.timezone,
        employment,
      );
      const { count } = await tx.routine.updateMany({
        where: { id: routineId, active: true },
        data: { nextRunAt },
      });
      if (count) await deps.jobs.enqueueIn(tx, routineWakeupJob(routineId, nextRunAt));
      // The plan was just made: a review fits the older routines to it before the next session.
      if (!known && plan?.runId === run.id) {
        const review = await tx.routine.findFirst({
          where: { botId: run.botId, role: EMPLOYEE_REVIEW, active: true },
          select: { id: true },
        });
        if (review) {
          await tx.routine.update({ where: { id: review.id }, data: { nextRunAt: now } });
          await deps.jobs.enqueueIn(tx, routineWakeupJob(review.id, now));
        }
      }
    });
    await deps.events.publishSpaceChange?.(run.spaceId, "routines");
  } catch (error) {
    // Its schedule starts the next session.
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
      role: { in: [EMPLOYEE_WORK, EMPLOYEE_REVIEW, EMPLOYEE_MADE, EMPLOYEE_TAKEN] },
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
  EMPLOYEE_PLAN_TOOL,
]);
/**
 * A work session reaches its owner through its reply, and leaves its instructions and routines to
 * the review, which pauses a routine rather than delete it.
 */
const WORK_HIDDEN_TOOLS: ReadonlySet<string> = new Set([
  "message_user",
  "call_user",
  "update_bot",
  "schedule_cancel",
]);

/** Enforced at dispatch too: what a model is offered is no boundary. */
export function employeeToolAllowed(name: string, run: RoleRun): boolean {
  if (employeeReviewSession(run)) return REVIEW_TOOLS.has(name);
  if (employeeWorkSession(run)) return !WORK_HIDDEN_TOOLS.has(name);
  return name !== EMPLOYEE_REPORT_TOOL && name !== EMPLOYEE_PLAN_TOOL;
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

const RESTORED = {
  name: true,
  prompt: true,
  crons: true,
  timezone: true,
  active: true,
  endsAt: true,
  inChat: true,
  sendToMessagingApp: true,
} satisfies Prisma.RoutineSelect;
const routineTextSchema = z.object({
  name: z.string(),
  prompt: z.string(),
  crons: z.array(z.string()),
  timezone: z.string(),
  active: z.boolean(),
  endsAt: z.coerce.date().nullable(),
  inChat: z.boolean(),
  sendToMessagingApp: z.boolean(),
});
type RoutineText = z.infer<typeof routineTextSchema>;
const takenSchema = z
  .array(z.object({ id: z.string(), before: routineTextSchema, left: routineTextSchema }))
  .catch([]);

const stored = (taken: z.infer<typeof takenSchema>) =>
  JSON.parse(JSON.stringify(taken)) as Prisma.InputJsonValue;

/**
 * Runs an employed agent's change to one of its owner's routines, keeping the routine as it was.
 * `before` is written ahead of the first change, so a crash between the two loses nothing.
 */
export async function employeeRoutineChange<T extends object>(
  ctx: Pick<RunContext, "deps" | "run">,
  args: Record<string, unknown>,
  change: () => Promise<T>,
): Promise<T | { error: string }> {
  const { prisma } = ctx.deps;
  const { run } = ctx;
  const routineId = typeof args.routineId === "string" ? args.routineId.trim() : "";
  if (!routineId || !(await employeeRoutine(ctx))) return change();
  const where = { id: routineId, botId: run.botId };
  const routine = await prisma.routine.findFirst({
    where,
    select: { ...RESTORED, role: true, userId: true, watch: true },
  });
  if (!routine || (routine.role !== null && routine.role !== EMPLOYEE_TAKEN)) return change();
  if (routine.userId !== run.userId)
    return { error: "Someone else made this routine. Leave it as it is." };
  if (routine.watch !== null || args.on !== undefined || args.watch !== undefined)
    return {
      error:
        "Leave the events and watches of the owner's routines as they are. Make a routine of your own with schedule_create instead.",
    };
  const keep = async (write: (taken: z.infer<typeof takenSchema>, now: RoutineText) => void) =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "botId" FROM bot_employments WHERE "botId" = ${run.botId} FOR UPDATE`;
      const [employment, row] = await Promise.all([
        tx.botEmployment.findUnique({ where: { botId: run.botId }, select: { takenOver: true } }),
        tx.routine.findFirst({ where, select: RESTORED }),
      ]);
      if (!employment || !row) return false;
      const taken = takenSchema.parse(employment.takenOver);
      write(taken, row);
      await tx.botEmployment.update({
        where: { botId: run.botId },
        data: { takenOver: stored(taken) },
      });
      await tx.routine.updateMany({ where, data: { role: EMPLOYEE_TAKEN } });
      return true;
    });
  const kept = await keep((taken, row) => {
    const known = taken.find(({ id }) => id === routineId);
    if (!known) taken.push({ id: routineId, before: row, left: row });
    // The owner changed it since: theirs is what comes back.
    else if (!sameText(known.left, row)) known.before = row;
  });
  if (!kept) return { error: "Employee mode is off." };
  const result = await change();
  if (!("error" in result))
    await keep((taken, row) => {
      const known = taken.find(({ id }) => id === routineId);
      if (known) known.left = row;
    });
  return result;
}

const sameText = (a: RoutineText, b: RoutineText) =>
  a.name === b.name &&
  a.prompt === b.prompt &&
  a.timezone === b.timezone &&
  a.crons.join("\n") === b.crons.join("\n");

/**
 * The owner's routines as they were before, once Employee mode is off. One the owner edited since
 * the agent last touched it stays as it is. All become ordinary routines again.
 */
export async function restoreTakenRoutines(
  deps: { jobs: JobPublisher },
  tx: Prisma.TransactionClient,
  botId: string,
  takenOver: unknown,
  now = new Date(),
): Promise<void> {
  const taken = new Map(takenSchema.parse(takenOver).map((entry) => [entry.id, entry]));
  const routines = await tx.routine.findMany({
    where: { botId, role: EMPLOYEE_TAKEN },
    select: { ...RESTORED, id: true, nextRunAt: true, resumeOnRestore: true },
  });
  for (const { id, nextRunAt: due, resumeOnRestore, ...row } of routines) {
    const entry = taken.get(id);
    const on = row.active || resumeOnRestore;
    const text = entry && sameText(entry.left, row) ? entry.before : row;
    // Whether it runs is the owner's when they switched it since, else as it was before.
    const wanted = entry && on === entry.left.active ? entry.before.active : on;
    const next = isOneShotRoutineCrons(text.crons)
      ? due && due > now
        ? due
        : null
      : nextCronDateAcross(text.crons, now, text.timezone);
    const nextRunAt = wanted && next && !(text.endsAt && next > text.endsAt) ? next : null;
    await tx.routine.update({
      where: { id },
      data: { ...text, role: null, resumeOnRestore: false, active: nextRunAt !== null, nextRunAt },
    });
    if (nextRunAt) await deps.jobs.enqueueIn(tx, routineWakeupJob(id, nextRunAt));
    else await deps.jobs.cancelIn(tx, routineJobKey(id));
  }
}

/** Planning and reviewing decide how all later work goes, so they think harder than usual. */
export async function employeeThinkingLevel<T extends string | null | undefined>(
  prisma: PrismaClient,
  run: SessionRun & RoleRun,
  saved: T,
): Promise<T | "high"> {
  if (saved === "high" || saved === "xhigh" || saved === "max") return saved;
  if (employeeReviewSession(run)) return "high";
  if (!employeeWorkSession(run)) return saved;
  const employment = await prisma.botEmployment.findUnique({
    where: { botId: run.botId },
    select: { plan: true },
  });
  return employment && !employeePlan(employment.plan) ? "high" : saved;
}
