import { randomUUID } from "node:crypto";
import type { AgentRunRequest, AgentRuntime, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { parseModelJson, plainTitle } from "@rakazo/adapters";
import type { Actor, HomeNewsItem } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { recordUsage } from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import * as z from "zod";
import {
  SHORT_HEADLINE_CHARS,
  shortHeadlinesInstructions,
  shortHeadlinesPrompt,
} from "./short-headlines.prompt.js";

/** Several small calls side by side answer sooner than one long one. */
const BATCH = 8;
/** The phone gives a request eight seconds from its start, the news search included. */
const ANSWER_WITHIN_MS = 6_500;
/** A headline the model could not shorten is not paid for again this long. */
const FAILED_MS = 60 * 60_000;
const CALL_TIMEOUT_MS = 20_000;
const CACHE_ENTRIES = 1_000;
/** A little over is still readable; far over means the model did not do as asked. */
const LONGEST = SHORT_HEADLINE_CHARS + 12;

const Answer = z.object({ headlines: z.array(z.string()) });
type UsageEvent = Extract<AgentRuntimeEvent, { type: "usage" }>;

export type ShortHeadlines = (
  actor: Actor,
  items: readonly HomeNewsItem[],
  /** When the person's request arrived. */
  startedAt: number,
) => Promise<HomeNewsItem[]>;

/**
 * Headlines short enough to read on one line, written by the model of the person's first bot. A
 * headline it has not shortened in time keeps its own words, and is short the next time.
 */
export function createShortHeadlines(deps: {
  prisma: PrismaClient;
  runtime: AgentRuntime;
  resolveModel: (scope: {
    userId: string;
    spaceId: string;
    botId: string;
  }) => Promise<AgentRunRequest["model"]>;
  answerWithinMs?: number;
}): ShortHeadlines {
  // By person: each one's model writes only what they read.
  const short = new Map<string, string>();
  const failed = new Map<string, number>();
  const asked = new Set<string>();
  const keep = <T>(map: Map<string, T>, key: string, value: T) => {
    map.delete(key);
    map.set(key, value);
    if (map.size > CACHE_ENTRIES) map.delete(map.keys().next().value!);
  };

  return async (actor, items, startedAt) => {
    const keyOf = (title: string) => `${actor.userId}\0${title}`;
    const titles = [...new Set(items.map((item) => item.title))].filter((title) => {
      const key = keyOf(title);
      if (title.length <= SHORT_HEADLINE_CHARS || short.has(key) || asked.has(key)) return false;
      return Date.now() - (failed.get(key) ?? Number.NEGATIVE_INFINITY) >= FAILED_MS;
    });
    if (titles.length && deps.runtime.describe().capabilities.compaction) {
      for (const title of titles) asked.add(keyOf(title));
      const work = shortenAll(actor, titles).finally(() => {
        for (const title of titles) {
          const key = keyOf(title);
          asked.delete(key);
          if (!short.has(key)) keep(failed, key, Date.now());
        }
      });
      let timer: NodeJS.Timeout | undefined;
      const waited = new Promise<void>((resolve) => {
        const left = startedAt + (deps.answerWithinMs ?? ANSWER_WITHIN_MS) - Date.now();
        timer = setTimeout(resolve, Math.max(0, left));
      });
      await Promise.race([bestEffort("shorten headlines", work), waited]);
      clearTimeout(timer);
    }
    return items.map((item) => {
      const title = short.get(keyOf(item.title));
      return title ? { ...item, title, fullTitle: item.title } : item;
    });
  };

  async function shortenAll(actor: Actor, titles: readonly string[]) {
    const bot = await deps.prisma.bot.findFirst({
      where: { userId: actor.userId, spaceId: actor.spaceId, archivedAt: null },
      orderBy: [{ pinned: "desc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    if (!bot) return;
    const scope = { userId: actor.userId, spaceId: actor.spaceId, botId: bot.id };
    const model = await deps.resolveModel(scope);
    // "scripted" means no model is configured; it would echo canned text.
    if (model.provider === "scripted") return;
    const batches = Array.from({ length: Math.ceil(titles.length / BATCH) }, (_, index) =>
      titles.slice(index * BATCH, (index + 1) * BATCH),
    );
    await Promise.all(batches.map((batch) => shorten(scope, model, batch)));
  }

  async function shorten(
    scope: { userId: string; spaceId: string; botId: string },
    model: AgentRunRequest["model"],
    titles: readonly string[],
  ) {
    const id = `short-headlines:${randomUUID()}`;
    // Usage kinds are a fixed set; an auxiliary call like this one counts as setup.
    const record = async (event: UsageEvent) => {
      await recordUsage(deps.prisma, event, { ...scope, operationId: id, operationKind: "setup" });
    };
    try {
      let text = "";
      for await (const event of deps.runtime.run(
        {
          botId: scope.botId,
          threadId: id,
          runId: id,
          usageOperationKind: "setup",
          onUsage: record,
          prompt: shortHeadlinesPrompt(titles),
          instructions: shortHeadlinesInstructions(),
          history: [],
          tools: [],
          model: { ...model, thinkingLevel: "off" },
          allowSilentEmpty: true,
        },
        {
          operationId: id,
          traceId: id,
          ...scope,
          signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
        },
      )) {
        if (event.type === "usage" && !event.accounted) await record(event);
        if (event.type === "done" && event.text) text = event.text;
      }
      const answer = parseModelJson(text, Answer)?.headlines;
      // A different count means they cannot be matched to their stories.
      if (answer?.length !== titles.length) throw new Error("unusable answer");
      for (const [index, title] of titles.entries()) {
        const shorter = plainTitle(answer[index]!);
        if (!shorter || shorter.length > LONGEST || shorter.length >= title.length) continue;
        keep(short, `${scope.userId}\0${title}`, shorter);
      }
    } catch (error) {
      getLogger().warn("shortening headlines failed", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
