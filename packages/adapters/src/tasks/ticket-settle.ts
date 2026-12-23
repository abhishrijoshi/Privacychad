import { ACTIVE_RUN_STATUSES } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import type { TicketChangeNotifier } from "./ticket-changes.js";
import { ticketIdsOfWakes } from "./ticket-context.js";

type SettleDeps = { prisma: PrismaClient; onTicketChange?: TicketChangeNotifier };

/** How far back the sweep looks for work whose end was not handled where it ended. */
const SWEEP_WINDOW_MS = 7 * 24 * 60 * 60_000;
const SWEEP_BATCH = 100;

/**
 * Ticket work that ended with its ticket still open leaves nobody working on it, so the ticket
 * goes to the person: to check when the work completed, stuck when it failed or was stopped.
 * A ticket changed since the work ended was already dealt with and is left alone.
 */
export async function settleTicketsOfEndedRuns(
  deps: SettleDeps,
  where: { id: string } | { completedAt: { gt: Date } },
): Promise<void> {
  // Only agents still holding an open ticket have anything to settle, which is nearly never.
  const open = await deps.prisma.ticket.findMany({
    where: { status: { in: ["todo", "doing"] }, archivedAt: null, assigneeBotId: { not: null } },
    distinct: ["assigneeBotId"],
    select: { assigneeBotId: true },
  });
  const botIds = open.flatMap((ticket) => ticket.assigneeBotId ?? []);
  if (!botIds.length) return;
  const runs = await deps.prisma.run.findMany({
    where: {
      ...where,
      botId: { in: botIds },
      trigger: "tickets",
      status: { in: ["completed", "failed", "cancelled"] },
    },
    orderBy: [{ completedAt: "desc" }, { id: "desc" }],
    take: SWEEP_BATCH,
    select: {
      id: true,
      spaceId: true,
      botId: true,
      status: true,
      createdAt: true,
      completedAt: true,
      task: { select: { prompt: true } },
    },
  });
  for (const spaceId of new Set(runs.map((run) => run.spaceId))) {
    const ended = runs.filter((run) => run.spaceId === spaceId);
    const active = await deps.prisma.run.findMany({
      where: { spaceId, trigger: "tickets", status: { in: [...ACTIVE_RUN_STATUSES] } },
      select: { id: true, task: { select: { prompt: true } } },
    });
    const ticketIds = await ticketIdsOfWakes(
      deps.prisma,
      spaceId,
      [...ended, ...active].map((run) => ({ id: run.id, prompt: run.task.prompt })),
    );
    const worked = new Set(active.map((run) => ticketIds.get(run.id)));
    for (const run of ended) {
      const ticketId = ticketIds.get(run.id);
      if (!ticketId || !run.completedAt || worked.has(ticketId)) continue;
      // A cloud agent it started still works on it, and wakes the bot when it is done.
      const cloudAgent = await deps.prisma.cloudAgent.findFirst({
        where: {
          spaceId,
          botId: run.botId,
          status: "running",
          cancelRequested: false,
          OR: [
            { createdAt: { gte: run.createdAt } },
            // An older one it sent back to work.
            { followupDispatchedAt: { gte: run.createdAt } },
          ],
        },
        select: { id: true },
      });
      const wake = cloudAgent
        ? null
        : await deps.prisma.run.findFirst({
            where: {
              spaceId,
              botId: run.botId,
              trigger: "cloud_agent",
              status: { in: [...ACTIVE_RUN_STATUSES] },
            },
            select: { id: true },
          });
      if (cloudAgent || wake) continue;
      const [ticket] = await deps.prisma.ticket.updateManyAndReturn({
        where: {
          id: ticketId,
          spaceId,
          assigneeBotId: run.botId,
          archivedAt: null,
          status: { in: ["todo", "doing"] },
          updatedAt: { lte: run.completedAt },
        },
        data: { status: run.status === "completed" ? "review" : "blocked" },
        select: { boardId: true },
      });
      if (!ticket) continue;
      await deps.onTicketChange?.({
        spaceId,
        boardId: ticket.boardId,
        ticketId,
        assigneeBotId: run.botId,
        wakeAssignee: false,
      });
    }
  }
}

/** The safety net for work that was stopped, expired or lost with its process. */
export function sweepEndedTicketRuns(deps: SettleDeps, now = new Date()): Promise<void> {
  return settleTicketsOfEndedRuns(deps, {
    completedAt: { gt: new Date(now.getTime() - SWEEP_WINDOW_MS) },
  });
}
