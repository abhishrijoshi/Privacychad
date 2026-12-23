import { randomUUID } from "node:crypto";
import type { RunStatus, TicketStatus } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  ensureBoard,
  provisionMessagingIdentity,
  runAsSystem,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ticketWakePrompt } from "../runs/wakeups/wakes.prompt.js";
import { sweepEndedTicketRuns } from "./ticket-settle.js";

const url = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE === "1" && url ? describe : describe.skip;

describePostgres("tasks whose work ended (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let identity: { userId: string; spaceId: string; botId: string; threadId: string };
  let board: Awaited<ReturnType<typeof ensureBoard>>;
  let number = 0;
  const address = `ticket-settle-${randomUUID()}@rakazo.test`;
  const ended = new Date(Date.now() - 60_000);

  beforeAll(async () => {
    db = createDb(url!);
    prisma = asSystem(db.prisma);
    identity = await runAsSystem("ticket settle fixture", () =>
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

  async function ticket(status: TicketStatus, changedAfterMs = -1000) {
    number += 1;
    return prisma.ticket.create({
      data: {
        boardId: board.id,
        spaceId: identity.spaceId,
        number,
        title: `Task ${number}`,
        status,
        assigneeBotId: identity.botId,
        updatedAt: new Date(ended.getTime() + changedAfterMs),
      },
    });
  }
  async function work(ticketNumber: number, status: RunStatus) {
    const { spaceId, botId, threadId, userId } = identity;
    const task = await prisma.task.create({
      data: {
        spaceId,
        botId,
        threadId,
        userId,
        status,
        prompt: ticketWakePrompt(`${board.ticketPrefix}-${ticketNumber}`),
      },
    });
    await prisma.run.create({
      data: {
        spaceId,
        botId,
        threadId,
        userId,
        taskId: task.id,
        trigger: "tickets",
        status,
        completedAt: status === "running" ? null : ended,
      },
    });
  }
  const statusOf = async (id: string) =>
    (await prisma.ticket.findUniqueOrThrow({ where: { id } })).status;

  it("asks the person about a task its agent left open, once", async () => {
    const finished = await ticket("doing");
    await work(finished.number, "completed");
    const stopped = await ticket("doing");
    await work(stopped.number, "cancelled");
    const onTicketChange = vi.fn(async () => undefined);

    await sweepEndedTicketRuns({ prisma, onTicketChange });
    await sweepEndedTicketRuns({ prisma, onTicketChange });

    expect(await statusOf(finished.id)).toBe("review");
    expect(await statusOf(stopped.id)).toBe("blocked");
    expect(
      onTicketChange.mock.calls.flat().filter((change) => {
        const { ticketId } = change as unknown as { ticketId: string };
        return ticketId === finished.id;
      }),
    ).toHaveLength(1);
  });

  it("leaves a task alone that was finished, changed since, or is being worked on again", async () => {
    const done = await ticket("done");
    await work(done.number, "completed");
    const sentBack = await ticket("todo", 5000);
    await work(sentBack.number, "completed");
    const again = await ticket("doing");
    await work(again.number, "completed");
    await work(again.number, "running");

    await sweepEndedTicketRuns({ prisma });

    expect(await statusOf(done.id)).toBe("done");
    expect(await statusOf(sentBack.id)).toBe("todo");
    expect(await statusOf(again.id)).toBe("doing");
  });
});
