import type { AdapterContext, ComputerRef, PageBrowserResult } from "@rakazo/adapter-kit";
import type { RunStatus } from "@rakazo/contracts";
import { hasLab } from "@rakazo/contracts";
import { isTerminal } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";

export interface DisposableBrowserDeps {
  /** The run's status and owner, read after the run settled. */
  runOwner: (runId: string) => Promise<{ status: string; userId: string } | null>;
  userLabs: (userId: string) => Promise<readonly string[] | null | undefined>;
  /** Whether another run still holds this computer, whose browser must be left alone. */
  computerShared: (computerId: string, runId: string) => Promise<boolean>;
  pageBrowser?: (
    computer: ComputerRef,
    request: { command: "forget" },
    context: AdapterContext,
  ) => Promise<PageBrowserResult>;
}

/**
 * Labs "Disposable browser": once a task that used the computer's browser has ended, close that
 * browser and empty its profile, so cookies, storage and sign-ins never reach the next task. A task
 * that only paused (waiting on the person or a takeover) keeps its browser, and so does a computer
 * another run is still using. Failing to forget never fails the run; it is logged.
 */
export async function forgetBrowserAfterTask(
  deps: DisposableBrowserDeps,
  run: { id: string },
  screen: { computer: ComputerRef; context: AdapterContext; computerId?: string | null },
): Promise<"forgot" | "skipped" | "failed"> {
  if (!deps.pageBrowser) return "skipped";
  try {
    const owner = await deps.runOwner(run.id);
    if (!owner || !isTerminal(owner.status as RunStatus)) return "skipped";
    if (!hasLab(await deps.userLabs(owner.userId), "disposable_browser")) return "skipped";
    if (screen.computerId && (await deps.computerShared(screen.computerId, run.id))) {
      return "skipped";
    }
    const result = await deps.pageBrowser(screen.computer, { command: "forget" }, screen.context);
    if (result.ok) return "forgot";
    getLogger().warn("disposable browser was not emptied", {
      runId: run.id,
      reason: typeof result.reason === "string" ? result.reason : "unknown",
    });
    return "failed";
  } catch (error) {
    getLogger().warn("disposable browser was not emptied", {
      runId: run.id,
      error: error instanceof Error ? error.name : "unknown",
    });
    return "failed";
  }
}

export function disposableBrowserDeps(
  prisma: PrismaClient,
  pageBrowser: DisposableBrowserDeps["pageBrowser"],
): DisposableBrowserDeps {
  return {
    pageBrowser,
    runOwner: (runId) =>
      runAsSystem("read run owner for disposable browser", () =>
        prisma.run.findUnique({ where: { id: runId }, select: { status: true, userId: true } }),
      ),
    userLabs: async (userId) =>
      (
        await runAsSystem("read labs for disposable browser", () =>
          prisma.user.findUnique({ where: { id: userId }, select: { labs: true } }),
        )
      )?.labs,
    computerShared: async (computerId, runId) =>
      (await runAsSystem("check computer leases for disposable browser", () =>
        prisma.computerExecutionLease.count({
          where: { computerId, runId: { not: runId }, expiresAt: { gt: new Date() } },
        }),
      )) > 0,
  };
}
