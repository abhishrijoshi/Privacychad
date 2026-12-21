import type { JobPublisher } from "@rakazo/adapter-kit";
import { wakeRun } from "@rakazo/adapters";
import type { Actor, BotScript } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  assertCanChangeLockedBot,
  ensureMemberThread,
  IsolationError,
  isPrivateBot,
} from "@rakazo/db";

export interface BotScriptsDeps {
  prisma: PrismaClient;
  jobs: JobPublisher;
}

type Row = {
  id: string;
  botId: string;
  name: string;
  description: string;
  language: string;
  inputs: unknown;
  reason: string;
  enabled: boolean;
  runs: number;
  failures: number;
  lastRunAt: Date | null;
  lastError: string | null;
  createdAt: Date;
};

function scriptDto(row: Row): BotScript {
  const inputs = Array.isArray(row.inputs)
    ? row.inputs.flatMap((input) =>
        input && typeof input === "object" && typeof (input as { name?: unknown }).name === "string"
          ? [
              {
                name: (input as { name: string }).name,
                description: String((input as { description?: unknown }).description ?? ""),
              },
            ]
          : [],
      )
    : [];
  return {
    id: row.id,
    botId: row.botId,
    name: row.name,
    description: row.description,
    language: row.language === "python" ? "python" : "bash",
    inputs,
    reason: row.reason === "routine" ? "routine" : "repeated",
    enabled: row.enabled,
    runs: row.runs,
    failures: row.failures,
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The prompt a Run press sends: the bot runs the script through its own shell, as always. */
export function runScriptPrompt(script: Pick<Row, "name" | "inputs">): string {
  const inputs = Array.isArray(script.inputs) && script.inputs.length > 0;
  return `Run your saved script "${script.name}" with the shell tool now and tell me how it went.${
    inputs ? " Ask me for any input you don't already know." : ""
  }`;
}

/** Saved scripts on the agent settings page: listed to whoever can see the bot, run and removed
 * by whoever can change it. */
export function createBotScriptsService(deps: BotScriptsDeps) {
  async function changeable(actor: Actor, scriptId: string) {
    return deps.prisma.$transaction(async (tx) => {
      const script = await tx.botScript.findFirst({
        where: { id: scriptId, spaceId: actor.spaceId },
      });
      if (!script) throw new IsolationError();
      await assertCanChangeLockedBot(tx, actor, script.botId);
      return script;
    });
  }

  return {
    async list(actor: Actor, botId: string): Promise<BotScript[]> {
      const rows = await deps.prisma.botScript.findMany({
        where: { spaceId: actor.spaceId, botId },
        orderBy: { createdAt: "asc" },
      });
      return rows.map(scriptDto);
    },

    async run(actor: Actor, scriptId: string): Promise<{ runId: string }> {
      const script = await changeable(actor, scriptId);
      const bot = await deps.prisma.bot.findUnique({
        where: { id: script.botId },
        include: { thread: true },
      });
      if (!bot?.thread || bot.archivedAt) throw new IsolationError();
      const threadId = isPrivateBot(bot)
        ? await ensureMemberThread(deps.prisma, { ...actor, botId: bot.id })
        : bot.thread.id;
      const task = await deps.prisma.task.create({
        data: {
          spaceId: actor.spaceId,
          botId: bot.id,
          threadId,
          userId: actor.userId,
          prompt: runScriptPrompt(script),
          status: "queued",
        },
      });
      const run = await deps.prisma.run.create({
        data: {
          spaceId: actor.spaceId,
          botId: bot.id,
          threadId,
          taskId: task.id,
          userId: actor.userId,
          status: "queued",
          trigger: "skill",
        },
      });
      await wakeRun(deps.jobs, run.id);
      return { runId: run.id };
    },

    async remove(actor: Actor, scriptId: string): Promise<{ ok: true }> {
      const script = await changeable(actor, scriptId);
      await deps.prisma.botScript.delete({ where: { id: script.id } });
      return { ok: true };
    },
  };
}
