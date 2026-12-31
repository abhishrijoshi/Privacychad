import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import {
  createRunExecutor,
  employeeActs,
  employeeEndsQuietly,
  employeeMessagesSpent,
  employeeNote,
  employeePlan,
  employeeRoutineChange,
  employeeThinkingLevel,
  runEmployeePlan,
  runEmployeeReport,
  settleEmployeeSession,
} from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, provisionMessagingIdentity, runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const MINUTE = 60_000;

describe.skipIf(!enabled)("Employee mode (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let me: { userId: string; spaceId: string; botId: string; threadId: string };
  let other: string;
  const address = `employee-${randomUUID()}@rakazo.test`;
  const jobs = {
    enqueue: vi.fn(async () => undefined),
    enqueueIn: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    cancelIn: vi.fn(async () => undefined),
  };
  const events = {
    publishSpaceChange: vi.fn(async () => undefined),
    notify: vi.fn(async () => undefined),
    append: vi.fn(async () => undefined),
  };
  const deps = () => ({ prisma, jobs, events, env: {}, sandbox: {} }) as unknown as RouterDeps;

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = asSystem(db.prisma);
    me = await runAsSystem("employee fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "email", address }),
    );
    other = randomUUID();
    await prisma.user.create({
      data: { id: other, name: "Other", email: `${randomUUID()}@rakazo.test` },
    });
  });
  afterAll(async () => {
    if (me) {
      await prisma.messagingIdentity.deleteMany({ where: { address } });
      await prisma.organization.deleteMany({ where: { id: me.spaceId } });
      await prisma.user.deleteMany({ where: { id: { in: [me.userId, other] } } });
    }
    await db?.prisma.$disconnect();
    await db?.pool.end();
  });

  const client = (userId = me.userId, sessionId: string | undefined = "session") =>
    createRouterClient(createRouter(deps()), {
      context: {
        actor: {
          userId,
          spaceId: me.spaceId,
          email: address,
          isDeploymentOwner: false,
        },
        sessionId,
      },
    }).employment;
  const start = (nonstop = true) =>
    client().start({ botId: me.botId, goal: "Grow the shop", nonstop, acceptedRisks: true });
  const session = (role: string) =>
    prisma.routine.findFirstOrThrow({ where: { botId: me.botId, role } });
  const employment = () => prisma.botEmployment.findUniqueOrThrow({ where: { botId: me.botId } });

  beforeEach(async () => {
    await prisma.run.deleteMany({ where: { botId: me.botId } });
    await prisma.message.deleteMany({ where: { threadId: me.threadId } });
    await client().stop({ botId: me.botId });
    await prisma.routine.deleteMany({ where: { botId: me.botId } });
    vi.clearAllMocks();
  });

  async function runOf(routineId: string | null, data: Record<string, unknown> = {}) {
    const { spaceId, botId, threadId, userId } = me;
    const task = await prisma.task.create({
      data: { spaceId, botId, threadId, userId, prompt: "Work", status: "running" },
    });
    const run = await prisma.run.create({
      data: {
        spaceId,
        botId,
        threadId,
        userId,
        taskId: task.id,
        routineId,
        trigger: "routine",
        status: "running",
        ...data,
      },
      include: { routine: { select: { role: true } } },
    });
    return run;
  }
  const ctxOf = (run: object) => ({ deps: { prisma }, run }) as never;

  it("starts only for the agent's owner, in the app, with the warning accepted", async () => {
    const input = { botId: me.botId, goal: "Grow the shop", acceptedRisks: true } as const;
    await expect(client(other).start(input)).rejects.toThrow();
    await expect(client(me.userId, "").start(input)).rejects.toThrow("Open the app");
    await expect(client().start({ ...input, acceptedRisks: false } as never)).rejects.toThrow();
    expect(await client().get({ botId: me.botId })).toBeNull();

    expect(await start()).toMatchObject({ goal: "Grow the shop", state: "resting", sessions: 0 });
    await expect(start()).rejects.toThrow("already on");
    expect((await employment()).acceptedAt.getTime()).toBeGreaterThan(Date.now() - MINUTE);
  });

  it("is refused where someone else has written to the agent", async () => {
    await prisma.message.create({
      data: {
        threadId: me.threadId,
        seq: 9_000,
        role: "user",
        authorUserId: other,
        clientNonce: randomUUID(),
        blocks: [{ kind: "text", text: "Hi" }],
      },
    });
    await expect(start()).rejects.toThrow("Someone else has written");
  });

  it("is refused where the organization makes everyone ask", async () => {
    const org = { where: { id: me.spaceId } };
    await prisma.organization.update({ ...org, data: { allowNeverAsk: false } });
    try {
      await expect(start()).rejects.toThrow("Employee mode is off here");
    } finally {
      await prisma.organization.update({ ...org, data: { allowNeverAsk: true } });
    }
  });

  const call = async (run: { id: string }, tool: typeof runEmployeePlan, args: object) => {
    const finish = vi.fn(async (result: unknown) => result);
    const ctx = {
      deps: { prisma, events, jobs },
      run,
      runId: run.id,
      secrets: ["hunter2-secret"],
    };
    return (await tool(ctx as never, { args, finish, executionId: "call" } as never)) as {
      error?: string;
      plan?: Array<{ id: string; state: string; title: string }>;
    };
  };
  const settle = (run: object, now = new Date()) =>
    settleEmployeeSession({ prisma, jobs, events } as never, run as never, now);
  const planned = async (items: object[]) => {
    const first = await runOf((await session("employee_work")).id);
    expect(await call(first, runEmployeePlan, { items })).not.toHaveProperty("error");
    return first;
  };

  it("plans first, posts the plan, and reviews the older routines right after", async () => {
    await start();
    const work = await session("employee_work");
    const first = await runOf(work.id);
    const review = await runOf((await session("employee_review")).id);
    expect(await employeeNote(prisma, first)).toContain("You have no plan yet");
    expect(await employeeThinkingLevel(prisma, first, "low")).toBe("high");
    const report = { progress: true, done: "Looked around", note: "Go on" };
    expect((await call(first, runEmployeeReport, report)).error).toContain("no plan yet");
    const items = [{ title: "List it in 15 directories", target: "15 listings live" }];
    expect((await call(review, runEmployeePlan, { items })).error).toContain("work session");
    expect((await call(first, runEmployeePlan, { items })).plan).toMatchObject([
      { id: "1", state: "open" },
    ]);
    expect(await call(first, runEmployeeReport, report)).toEqual({ ok: true });
    expect(await employeeEndsQuietly(prisma, first)).toBe(false);
    await settle(first);
    expect((await session("employee_review")).nextRunAt!.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await employeeNote(prisma, review)).toContain("your first review");

    const next = await runOf(work.id);
    expect(await employeeNote(prisma, next)).toContain("List it in 15 directories");
    expect(await employeeThinkingLevel(prisma, next, "low")).toBe("low");
    expect(await employeeEndsQuietly(prisma, next)).toBe(true);
    expect(await client().get({ botId: me.botId })).toMatchObject({
      plan: [{ title: "List it in 15 directories", target: "15 listings live" }],
      activity: [{ done: "Looked around" }],
    });
  });

  it("is sent back once when it stops early with work left", async () => {
    await start();
    await planned([{ title: "Write to partners" }]);
    const work = await session("employee_work");
    const idle = { progress: false, done: "Checked for replies", note: "None" };
    const run = await runOf(work.id);
    expect((await call(run, runEmployeeReport, idle)).error).toContain("Write to partners");
    expect(await call(run, runEmployeeReport, idle)).toEqual({ ok: true });
    const short = await runOf(work.id);
    const good = { ...idle, progress: true };
    expect((await call(short, runEmployeeReport, good)).error).toContain("Too early");
    const long = await runOf(work.id, { createdAt: new Date(Date.now() - 20 * MINUTE) });
    expect(await call(long, runEmployeeReport, good)).toEqual({ ok: true });
    await call(long, runEmployeePlan, {
      items: [{ id: "1", state: "waiting", needsOwner: true }],
    });
    // Everything waiting is no reason to stop either: it looks for new work once.
    const waiting = await runOf(work.id);
    expect((await call(waiting, runEmployeeReport, idle)).error).toContain("no open work left");
    expect(await call(waiting, runEmployeeReport, idle)).toEqual({ ok: true });
  });

  it("keeps the report of a session that ends after being sent back", async () => {
    await start();
    await planned([{ title: "Write to partners" }]);
    const run = await runOf((await session("employee_work")).id);
    const report = { progress: true, important: true, done: "Wrote to one", note: "Two left" };
    expect((await call(run, runEmployeeReport, report)).error).toContain("Too early");
    expect(await employeeEndsQuietly(prisma, run)).toBe(false);
    await settle(run);
    const { activity } = (await client().get({ botId: me.botId }))!;
    expect(activity).toMatchObject([{ done: "Wrote to one" }]);
    expect((await employment()).stalled).toBe(0);
  });

  it("rests briefly after a suspicious page held a session back", async () => {
    await start();
    await planned([{ title: "One", state: "waiting", needsOwner: true }]);
    const work = await session("employee_work");
    const restAfter = async (run: object) => {
      const now = new Date();
      await settle(run, now);
      return ((await session("employee_work")).nextRunAt!.getTime() - now.getTime()) / MINUTE;
    };
    expect(await restAfter(await runOf(work.id))).toBe(60);
    const held = await runOf(work.id);
    await prisma.auditEvent.create({
      data: {
        organizationId: me.spaceId,
        spaceId: me.spaceId,
        actorType: "system",
        action: "security.injection_detected",
        outcome: "success",
        runId: held.id,
      },
    });
    expect(await restAfter(held)).toBe(5);
  });

  it("starts the next session soon when a review adds work", async () => {
    await start();
    await planned([{ title: "One", state: "waiting", needsOwner: true }]);
    const work = await session("employee_work");
    const later = new Date(Date.now() + 60 * MINUTE);
    await prisma.routine.update({ where: { id: work.id }, data: { nextRunAt: later } });
    const review = await runOf((await session("employee_review")).id);
    await call(review, runEmployeePlan, { items: [{ id: "1", result: "No reply" }] });
    expect((await session("employee_work")).nextRunAt).toEqual(later);
    await call(review, runEmployeePlan, { items: [{ title: "Two" }] });
    const next = (await session("employee_work")).nextRunAt!.getTime();
    expect(next).toBeLessThanOrEqual(Date.now() + 5 * MINUTE);
  });

  it("keeps the plan by piece, without secrets or unknown pieces", async () => {
    await start();
    const run = await planned([{ title: "One" }, { title: "Two" }]);
    const change = (item: object) => call(run, runEmployeePlan, { items: [item] });
    expect((await change({ id: "9", state: "done" })).error).toContain("no piece 9");
    expect((await change({ target: "3" })).error).toContain("title");
    expect((await change({ title: "hunter2-secret" })).error).toContain("secrets");
    expect((await change({ id: "1", link: "javascript:alert(1)" })).error).toBeTruthy();
    await change({ id: "1", state: "done", result: "Live", link: "https://example.com/a" });
    expect((await change({ title: "Three" })).plan).toMatchObject([
      { id: "1", title: "One", state: "done", result: "Live" },
      { id: "2", state: "open" },
      { id: "3", title: "Three" },
    ]);
  });

  it("starts again after 5 minutes, rests only while everything waits, and slows down when stuck", async () => {
    await start();
    await settle(await planned([{ title: "One" }]));
    const work = await session("employee_work");
    const end = async (report?: { progress: boolean; restMinutes?: number }) => {
      const run = await runOf(work.id);
      if (report)
        await prisma.botEmployment.update({
          where: { botId: me.botId },
          data: { report: { ...report, note: "Go on", done: "Did a step", runId: run.id } },
        });
      const now = new Date();
      await settle(run, now);
      const next = (await session("employee_work")).nextRunAt!;
      return (next.getTime() - now.getTime()) / MINUTE;
    };
    const change = async (item: object) =>
      call(await runOf(work.id), runEmployeePlan, { items: [{ id: "1", ...item }] });
    expect(await end({ progress: true })).toBe(5);
    expect(await end({ progress: true, restMinutes: 60 })).toBe(5);
    await change({ state: "waiting", waitMinutes: 20 });
    expect(await end({ progress: true })).toBe(20);
    expect((await change({ state: "waiting" })).error).toContain("waits for what");
    await change({ state: "waiting", needsOwner: true });
    expect(await end({ progress: true, restMinutes: 40 })).toBe(40);
    expect(await end({ progress: true })).toBe(60);
    await change({ state: "open" });
    expect(await end()).toBe(5);
    expect(await end({ progress: false })).toBe(5);
    expect(await end({ progress: false })).toBe(15);
    expect(await end({ progress: false })).toBe(30);
    expect(await end()).toBe(60);
    expect(await end()).toBe(60);
    expect(await end({ progress: true })).toBe(5);
    expect(await client().get({ botId: me.botId })).toMatchObject({ lastNote: "Did a step" });
  });

  it("rests an hour and stays quiet at night unless its owner chose nonstop", async () => {
    await start(false);
    const work = await session("employee_work");
    await prisma.routine.updateMany({ where: { botId: me.botId }, data: { timezone: "UTC" } });
    const end = async (at: string) => {
      await settle(await runOf(work.id), new Date(at));
      return (await session("employee_work")).nextRunAt!.toISOString();
    };
    await planned([{ title: "One" }]);
    expect(await end("2027-03-01T10:20:00.000Z")).toBe("2027-03-01T11:20:00.000Z");
    expect(await end("2027-03-01T22:20:00.000Z")).toBe("2027-03-02T07:00:00.000Z");
    await client().setNonstop({ botId: me.botId, nonstop: true });
    expect((await session("employee_work")).crons[0]).toMatch(/^\d+,\d+,\d+ \* /);
    // Nonstop works through the night; the third session without progress rests 15 minutes.
    expect(await end("2027-03-01T22:20:00.000Z")).toBe("2027-03-01T22:35:00.000Z");
  });

  it("changes the owner's routines for its goal and puts them back when it is turned off", async () => {
    await start();
    const make = (name: string, data: object = {}) =>
      prisma.routine.create({ data: { ...ownRoutine(), name, ...data } });
    const [changed, edited, paused, untouched] = await Promise.all(
      ["Changed", "Edited", "Paused", "Untouched"].map((name) => make(name)),
    );
    const theirs = await make("Theirs", { userId: other });
    const review = await runOf((await session("employee_review")).id);
    const change = (id: string, data: object, run = review) =>
      employeeRoutineChange(ctxOf(run), { routineId: id }, async () => {
        await prisma.routine.update({ where: { id }, data });
        return { ok: true };
      });
    const now = (id: string) => prisma.routine.findUniqueOrThrow({ where: { id } });
    await change(changed!.id, { prompt: "Better", crons: ["0 7 * * *"] });
    await change(changed!.id, { prompt: "Best" });
    await change(edited!.id, { prompt: "Better" });
    await change(paused!.id, { active: false, nextRunAt: null });
    expect(await change(theirs.id, { prompt: "Mine" })).toHaveProperty("error");
    expect(await now(theirs.id)).toMatchObject({ prompt: "Do it", role: null });
    expect(await now(changed!.id)).toMatchObject({ prompt: "Best", role: "employee_taken" });
    expect(await employeeActs(ctxOf(await runOf(changed!.id)))).toBe(true);
    // A run of the owner's own chat changes a routine for good.
    const chat = await runOf(null, { trigger: "user" });
    await change(untouched!.id, { prompt: "Asked for" }, chat);

    await client().setPaused({ botId: me.botId, paused: true });
    expect((await now(changed!.id)).active).toBe(false);
    await client().setPaused({ botId: me.botId, paused: false });
    expect((await now(changed!.id)).active).toBe(true);
    await prisma.routine.update({ where: { id: edited!.id }, data: { prompt: "The owner's" } });

    await client().stop({ botId: me.botId });
    const original = { prompt: "Do it", crons: ["0 9 * * *"], active: true, role: null };
    expect(await now(changed!.id)).toMatchObject(original);
    expect(await now(paused!.id)).toMatchObject(original);
    expect((await now(paused!.id)).nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    expect(await now(edited!.id)).toMatchObject({ ...original, prompt: "The owner's" });
    expect(await now(untouched!.id)).toMatchObject({ prompt: "Asked for", role: null });
    await prisma.routine.deleteMany({ where: { id: theirs.id } });
  });

  it("gives an agent employed before an update the new instructions", async () => {
    await start();
    const work = await session("employee_work");
    const due = new Date(Date.now() - 1_000);
    await prisma.routine.update({
      where: { id: work.id },
      data: { prompt: "Old text", crons: ["53 * * * *"], nextRunAt: due },
    });
    await createRunExecutor(deps() as never).wakeRoutine(work.id, due.toISOString());
    expect(await session("employee_work")).toMatchObject({
      prompt: expect.stringContaining("You are the owner's employee"),
      crons: ["13,33,53 * * * *"],
    });
    expect(employeePlan((await employment()).plan)).toBeNull();
  });

  it("keeps to itself what is not important, until the morning summary is due", async () => {
    await start();
    await planned([{ title: "Find suppliers" }]);
    const work = await session("employee_work");
    const longAgo = { createdAt: new Date(Date.now() - 20 * MINUTE) };
    const run = await runOf(work.id, longAgo);
    const report = (args: object, of = run) =>
      call(of, runEmployeeReport, { done: "Did a step", ...args });
    const quiet = () => employeeEndsQuietly(prisma, run);
    expect(await quiet()).toBe(true);
    await report({ progress: true, note: "Found two suppliers" });
    expect(await quiet()).toBe(true);
    expect(await report({ progress: true, note: "It is hunter2-secret" })).toHaveProperty("error");
    // Another session's report says nothing about this one.
    await report(
      { progress: true, note: "Sold out", important: true },
      await runOf(work.id, longAgo),
    );
    expect(await quiet()).toBe(true);
    await report({ progress: true, note: "Sold out", important: true });
    expect(await quiet()).toBe(false);
    await report({ progress: true, note: "Found two suppliers" });
    await prisma.botEmployment.update({
      where: { botId: me.botId },
      data: { summaryAt: new Date(Date.now() - 24 * 60 * MINUTE) },
    });
    expect(await quiet()).toBe(false);
    expect(await employeeNote(prisma, run)).toContain("morning summary is due");
    await settleEmployeeSession({ prisma, jobs, events } as never, run);
    expect(await employeeNote(prisma, await runOf(work.id))).toMatch(/Found two suppliers/);
    expect((await employment()).summaryAt.getTime()).toBeGreaterThan(Date.now() - MINUTE);
  });

  it("runs one session at a time, and goes on beside a question that waits", async () => {
    await start();
    const work = await session("employee_work");
    const wake = async () => {
      const due = new Date(Date.now() - 1_000);
      await prisma.routine.update({ where: { id: work.id }, data: { nextRunAt: due } });
      const before = await prisma.run.count({ where: { routineId: work.id } });
      await createRunExecutor(deps() as never).wakeRoutine(work.id, due.toISOString());
      return (await prisma.run.count({ where: { routineId: work.id } })) - before;
    };
    const timer = () => ({ clientNonce: `routine-timer:${work.id}:${randomUUID()}` });
    const busy = await runOf(work.id, { ...timer(), startedAt: new Date() });
    expect(await wake()).toBe(0);
    // Its own schedule stays, so a session that never ends is followed by another.
    expect((await session("employee_work")).nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    await prisma.run.update({ where: { id: busy.id }, data: { status: "waiting_input" } });
    expect(await wake()).toBe(1);
    expect((await prisma.run.findUniqueOrThrow({ where: { id: busy.id } })).status).toBe(
      "waiting_input",
    );
  });

  it("acts without asking only in its own sessions and routines, while it is on", async () => {
    await start();
    const work = await runOf((await session("employee_work")).id);
    const own = await prisma.routine.create({
      data: { ...ownRoutine(), name: "Mine" },
    });
    const made = await prisma.routine.create({
      data: { ...ownRoutine(), name: "Made", role: "employee_made" },
    });
    expect(await employeeActs(ctxOf(work))).toBe(true);
    expect(await employeeActs(ctxOf(await runOf(made.id)))).toBe(true);
    expect(await employeeActs(ctxOf(await runOf(own.id)))).toBe(false);
    expect(await employeeActs(ctxOf(await runOf(null, { trigger: "user" })))).toBe(false);

    await client().setPaused({ botId: me.botId, paused: true });
    expect(await employeeActs(ctxOf(work))).toBe(false);
  });
  const ownRoutine = () => ({
    spaceId: me.spaceId,
    botId: me.botId,
    userId: me.userId,
    prompt: "Do it",
    crons: ["0 9 * * *"],
    active: true,
    nextRunAt: new Date(Date.now() + 60 * MINUTE),
  });

  it("asks from the 26th message of a day", async () => {
    await start();
    const run = await runOf((await session("employee_work")).id);
    const send = (kind: string, count: number) =>
      prisma.externalEffect.createMany({
        data: Array.from({ length: count }, () => ({
          spaceId: me.spaceId,
          runId: run.id,
          kind,
          idempotencyKey: randomUUID(),
          status: "completed",
          request: {},
          reviewDecision: "allow_all",
        })),
      });
    await send("send_email", 12);
    await send("SLACK_SEND_MESSAGE", 12);
    await send("notion_create_page", 9);
    expect(await employeeMessagesSpent(ctxOf(run), "allow_all")).toBe(false);
    await send("twitter_create_post", 1);
    expect(await employeeMessagesSpent(ctxOf(run), "allow_all")).toBe(true);
  });

  it("stops everything when paused, takes it up again, and leaves its routines behind, paused", async () => {
    await start();
    const running = await runOf((await session("employee_work")).id);
    const made = await prisma.routine.create({
      data: { ...ownRoutine(), name: "Made", role: "employee_made" },
    });
    const madeNow = () => prisma.routine.findUniqueOrThrow({ where: { id: made.id } });

    const paused = await client().setPaused({ botId: me.botId, paused: true });
    expect(paused).toMatchObject({ state: "paused", nextSessionAt: null });
    expect((await prisma.run.findUniqueOrThrow({ where: { id: running.id } })).status).toBe(
      "cancelled",
    );
    expect((await madeNow()).active).toBe(false);
    expect(await client().setPaused({ botId: me.botId, paused: false })).toMatchObject({
      state: "resting",
    });
    expect((await madeNow()).active).toBe(true);

    await client().stop({ botId: me.botId });
    expect(await client().get({ botId: me.botId })).toBeNull();
    expect(await prisma.routine.findMany({ where: { botId: me.botId } })).toMatchObject([
      { id: made.id, active: false, role: null },
    ]);
  });

  it("does not run for an agent that changed hands", async () => {
    await start();
    const work = await session("employee_work");
    await prisma.botEmployment.update({ where: { botId: me.botId }, data: { userId: other } });
    await createRunExecutor(deps() as never).wakeRoutine(work.id, work.nextRunAt!.toISOString());
    expect(await prisma.run.count({ where: { routineId: work.id } })).toBe(0);
    expect((await session("employee_work")).active).toBe(false);
    await prisma.botEmployment.update({ where: { botId: me.botId }, data: { userId: me.userId } });
  });
});
