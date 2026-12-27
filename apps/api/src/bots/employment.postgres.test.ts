import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import {
  createRunExecutor,
  employeeActs,
  employeeEndsQuietly,
  employeeMessagesSpent,
  employeeNote,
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
  const start = () =>
    client().start({ botId: me.botId, goal: "Grow the shop", acceptedRisks: true });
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

  it("starts the next session 5 minutes after one ends, rests as asked and slows down when stuck", async () => {
    await start();
    const work = await session("employee_work");
    const end = async (report?: { progress: boolean; restMinutes?: number }) => {
      const run = await runOf(work.id);
      if (report)
        await prisma.botEmployment.update({
          where: { botId: me.botId },
          data: { report: { ...report, note: "Did a step", runId: run.id } },
        });
      const now = new Date();
      await settleEmployeeSession({ prisma, jobs, events } as never, run, now);
      const next = (await session("employee_work")).nextRunAt!;
      return (next.getTime() - now.getTime()) / MINUTE;
    };
    expect(await end({ progress: true })).toBe(5);
    expect(await end({ progress: true, restMinutes: 90 })).toBe(90);
    expect(await end()).toBe(5);
    expect(await end({ progress: false })).toBe(5);
    expect(await end({ progress: false })).toBe(15);
    expect(await end({ progress: false })).toBe(30);
    for (let session = 0; session < 5; session++) await end();
    expect(await end()).toBe(180);
    expect(await end({ progress: true })).toBe(5);
    expect(await client().get({ botId: me.botId })).toMatchObject({ lastNote: "Did a step" });
  });

  it("keeps to itself what is not important, until the morning summary is due", async () => {
    await start();
    const work = await session("employee_work");
    const run = await runOf(work.id);
    const report = async (args: object, of = run) => {
      const finish = vi.fn(async (result: unknown) => result);
      const ctx = { ...(ctxOf(of) as object), runId: of.id, secrets: ["hunter2-secret"] };
      return runEmployeeReport(ctx as never, { args, finish, executionId: "call" } as never);
    };
    const quiet = () => employeeEndsQuietly(prisma, run);
    expect(await quiet()).toBe(true);
    await report({ progress: true, note: "Found two suppliers" });
    expect(await quiet()).toBe(true);
    expect(await report({ progress: true, note: "It is hunter2-secret" })).toHaveProperty("error");
    // Another session's report says nothing about this one.
    await report({ progress: true, note: "Sold out", important: true }, await runOf(work.id));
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
    // Its hourly schedule stays, so a session that never ends is followed by another.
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
