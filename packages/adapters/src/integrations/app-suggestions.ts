import { storedLabOn } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging";
import { repeatedTaskMatch } from "../bots/bot-scripts.js";
import type { RunContext } from "../runs/assembly/run-context.js";

const MAX_DISMISSED = 200;

/** The site a host belongs to, without www. */
export function suggestionSite(host: string): string {
  return host
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
}

export function suggestionText(site: string, lastRunTokens: number | undefined): string {
  const cost =
    lastRunTokens && lastRunTokens > 0
      ? ` The last time you did this task it used about ${Math.round(lastRunTokens / 1000)}k tokens; a connected app usually needs a small fraction of that (an estimate).`
      : "";
  return `This task repeats, and you are doing it in the browser on ${site}.${cost} Once, after the task, offer the person a choice: keep using the browser, or connect an app for ${site}. Find up to three matching apps with find_tool and name them. Connect one only with connect_app, which asks them first. If they say not to ask again, call dismiss_app_suggestion with site ${site}.`;
}

/**
 * Once per run, for a repeated task the bot does in the browser: a note asking it to offer an
 * app instead. Off when the person turned Recommendations off in Labs, or dismissed the site.
 */
export async function appSuggestionFor(ctx: RunContext, host: string): Promise<string | undefined> {
  const state = ctx.state;
  if (state.appSuggestionOffered) return undefined;
  const site = suggestionSite(host);
  if (!site.includes(".")) return undefined;
  const found = await bestEffort(
    "app suggestion",
    (async () => {
      const user = await ctx.deps.prisma.user.findUnique({
        where: { id: ctx.run.userId },
        select: { labs: true, appSuggestionsDismissed: true },
      });
      if (!user || !storedLabOn(user.labs, "recommendations")) return undefined;
      if (user.appSuggestionsDismissed.includes(site)) return undefined;
      const match = await repeatedTaskMatch(ctx.deps.prisma, {
        id: ctx.runId,
        routineId: ctx.run.routineId,
        botId: ctx.bot.id,
        userId: ctx.run.userId,
        sourceMessageId: ctx.run.sourceMessageId,
      });
      if (!match) return undefined;
      const previousRunId =
        match.previousRunId ??
        (ctx.run.routineId
          ? (
              await ctx.deps.prisma.run.findFirst({
                where: { routineId: ctx.run.routineId, id: { not: ctx.runId } },
                orderBy: { createdAt: "desc" },
                select: { id: true },
              })
            )?.id
          : undefined);
      const usage = previousRunId
        ? await ctx.deps.prisma.usageRecord.aggregate({
            where: { runId: previousRunId },
            _sum: { totalTokens: true },
          })
        : undefined;
      return suggestionText(site, usage?._sum.totalTokens ?? undefined);
    })(),
  );
  if (found) state.appSuggestionOffered = true;
  return found ?? undefined;
}

/** Saves the person's "don't ask again" for one site. */
export async function dismissAppSuggestion(
  ctx: RunContext,
  site: unknown,
): Promise<{ ok: true; site: string } | { error: string }> {
  const name = typeof site === "string" ? suggestionSite(site.trim()) : "";
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name))
    return { error: "Give the site as a host name, like example.com." };
  const user = await ctx.deps.prisma.user.findUnique({
    where: { id: ctx.run.userId },
    select: { appSuggestionsDismissed: true },
  });
  const dismissed = [...new Set([...(user?.appSuggestionsDismissed ?? []), name])].slice(
    -MAX_DISMISSED,
  );
  await ctx.deps.prisma.user.update({
    where: { id: ctx.run.userId },
    data: { appSuggestionsDismissed: dismissed },
  });
  return { ok: true, site: name };
}
