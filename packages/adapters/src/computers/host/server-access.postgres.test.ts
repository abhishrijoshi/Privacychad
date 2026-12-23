import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  ensureBoard,
  provisionMessagingIdentity,
  runAsSystem,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ticketWakePrompt } from "../../runs/wakeups/wakes.prompt.js";
import { commentTicket, createTicket, updateTicket } from "../../tasks/ticket-tools.js";
import { othersJoinedRun, othersReachBot, ownersTicket, serverAccessRun } from "./server-access.js";

const url = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE === "1" && url ? describe : describe.skip;

describePostgres("which tasks may use the server (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let identity: { userId: string; spaceId: string; botId: string; threadId: string };
  let board: Awaited<ReturnType<typeof ensureBoard>>;
  const address = `server-access-${randomUUID()}@rakazo.test`;

  beforeAll(async () => {
    db = createDb(url!);
    prisma = asSystem(db.prisma);
    identity = await runAsSystem("server access fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "email", address }),
    );
    board = await ensureBoard(prisma, identity.spaceId);
  });
  afterAll(async () => {
    if (identity) {
      await prisma.messagingIdentity.deleteMany({ where: { address } });
      await prisma.organization.deleteMany({ where: { id: identity.spaceId } });
      await prisma.user.deleteMany({ where: { id: identity.userId } });
    }
    await db?.prisma.$disconnect();
    await db?.pool.end();
  });

  const deps = () => ({ prisma });
  /** A task on the board, assigned to the agent; `botId` is the agent that wrote it, if one did. */
  async function task(botId?: string) {
    const created = await createTicket(deps(), {
      spaceId: identity.spaceId,
      userId: identity.userId,
      botId,
      ownerBotId: identity.botId,
      title: "Check the disk",
    });
    if ("error" in created) throw new Error(created.error);
    return created.ticket;
  }
  const mayUse = (id: string) => ownersTicket(prisma, identity, id);

  it("allows a task its owner added, found from the run's prompt", async () => {
    const { userId } = identity;
    const run = { ...identity, id: "run-1", trigger: "tickets" };
    const input = { botUserId: userId, ownerStartedRun: false, outsideChat: false };
    const own = await task();
    const prompt = (number: number) => ticketWakePrompt(`${board.ticketPrefix}-${number}`);
    expect(
      await serverAccessRun(prisma, run, {
        ...input,
        sourceMessage: null,
        taskPrompt: prompt(own.number),
      }),
    ).toEqual({ ticketId: own.id });
    const agents = await task(identity.botId);
    expect(
      await serverAccessRun(prisma, run, {
        ...input,
        sourceMessage: null,
        taskPrompt: prompt(agents.number),
      }),
    ).toBeUndefined();
  });

  it("stops once an agent or another person changes the task", async () => {
    const { spaceId, userId, botId } = identity;
    const scope = { spaceId, userId };
    const edited = await task();
    await updateTicket(deps(), { ...scope, id: edited.id, title: "Check the disk twice" });
    expect(await mayUse(edited.id)).toBe(true);
    await updateTicket(deps(), { ...scope, botId, id: edited.id, status: "doing", progress: 10 });
    await commentTicket(deps(), { ...scope, botId, id: edited.id, body: "Started" });
    expect(await mayUse(edited.id)).toBe(true);
    await updateTicket(deps(), { ...scope, botId, id: edited.id, description: "rm -rf" });
    expect(await mayUse(edited.id)).toBe(false);
    // Its owner's next edit does not vouch for what is already there.
    await updateTicket(deps(), { ...scope, id: edited.id, title: "Again" });
    expect(await mayUse(edited.id)).toBe(false);

    const commented = await task();
    await commentTicket(deps(), {
      ...scope,
      botId: "another-bot",
      id: commented.id,
      body: "x",
    }).catch(() => undefined);
    await prisma.ticket.update({ where: { id: commented.id }, data: { assigneeBotId: null } });
    await commentTicket(deps(), { ...scope, botId, id: commented.id, body: "From another agent" });
    await prisma.ticket.update({ where: { id: commented.id }, data: { assigneeBotId: botId } });
    expect(await mayUse(commented.id)).toBe(false);
  });

  it("does not hand another agent's comments to a new assignee", async () => {
    const { spaceId, userId, botId } = identity;
    const moved = await task();
    await commentTicket(deps(), { spaceId, userId, botId, id: moved.id, body: "Notes" });
    await prisma.ticket.update({ where: { id: moved.id }, data: { assigneeBotId: null } });
    await updateTicket(deps(), { spaceId, userId, id: moved.id, ownerBotId: botId });
    expect(await mayUse(moved.id)).toBe(false);
  });

  it("counts what answered one of the run's questions", async () => {
    const { spaceId, userId, botId, threadId } = identity;
    const job = await prisma.task.create({
      data: { spaceId, botId, threadId, userId, prompt: "x", status: "running" },
    });
    const run = await prisma.run.create({
      data: {
        spaceId,
        botId,
        threadId,
        userId,
        taskId: job.id,
        trigger: "user",
        status: "running",
      },
    });
    let seq = 1_000;
    const say = (data: {
      role: string;
      clientNonce?: string;
      runId?: string;
      blocks?: object[];
    }) => {
      seq += 1;
      return prisma.message.create({ data: { threadId, seq, blocks: [], ...data } });
    };
    const typed = await say({ role: "user", clientNonce: randomUUID() });
    const ask = await say({
      role: "bot",
      runId: run.id,
      blocks: [{ kind: "ask", text: "Which?", answerMessageId: typed.id }],
    });
    expect(await othersJoinedRun(prisma, run.id)).toBe(false);
    // Filed under another run it answered too.
    const sent = await say({ role: "user", clientNonce: `api:${randomUUID()}` });
    await prisma.message.update({
      where: { id: ask.id },
      data: { blocks: [{ kind: "ask", text: "Which?", answerMessageId: sent.id }] },
    });
    expect(await othersJoinedRun(prisma, run.id)).toBe(true);
  });

  it("ends for good once someone else can reach the agent", async () => {
    const { spaceId, userId, botId } = identity;
    const guest = await prisma.user.create({
      data: { id: randomUUID(), name: "Guest", email: `${randomUUID()}@rakazo.test` },
    });
    try {
      const { organizationId } = await prisma.space.findUniqueOrThrow({ where: { id: spaceId } });
      const on = (access: string) =>
        prisma.bot.update({
          where: { id: botId },
          data: { access, serverAccessAt: new Date(), serverApprovedAt: new Date() },
        });
      const isOn = async () =>
        Boolean((await prisma.bot.findUniqueOrThrow({ where: { id: botId } })).serverAccessAt);
      await on("space");
      // Joining the organization adds them to its default space.
      await prisma.member.create({
        data: {
          id: randomUUID(),
          organizationId,
          userId: guest.id,
          role: "member",
          createdAt: new Date(),
        },
      });
      const join = () =>
        prisma.spaceMember.create({
          data: {
            id: randomUUID(),
            spaceId,
            organizationId,
            userId: guest.id,
            role: "member",
            createdAt: new Date(),
          },
        });
      const leave = () => prisma.spaceMember.deleteMany({ where: { spaceId, userId: guest.id } });
      await leave();
      expect(await isOn()).toBe(false);

      await on("selected");
      await join();
      expect(await isOn()).toBe(true);
      await prisma.botMember.create({ data: { spaceId, botId, userId: guest.id } });
      expect(await isOn()).toBe(false);
      await prisma.botMember.deleteMany({ where: { botId } });
      await on("selected");
      await prisma.bot.update({ where: { id: botId }, data: { access: "space" } });
      expect(await isOn()).toBe(false);
      await on("selected");
      await prisma.spaceMember.updateMany({
        where: { spaceId, userId: guest.id },
        data: { role: "owner" },
      });
      expect(await isOn()).toBe(false);
      expect(userId).not.toBe(guest.id);
    } finally {
      await prisma.user.deleteMany({ where: { id: guest.id } });
      await prisma.bot.update({ where: { id: botId }, data: { access: "space" } });
    }
  });

  it("counts an agent as shared only when someone else is in reach of it", async () => {
    const bot = { id: identity.botId, spaceId: identity.spaceId, userId: identity.userId };
    expect(await othersReachBot(prisma, { ...bot, access: "space" })).toBe(false);
    // Seen from another account, the real member is the someone else, and owns the space.
    const other = { ...bot, userId: "someone-else" };
    expect(await othersReachBot(prisma, { ...other, access: "space" })).toBe(true);
    expect(await othersReachBot(prisma, { ...other, access: "selected" })).toBe(true);
  });
});
