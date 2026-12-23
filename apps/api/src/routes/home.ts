import { ORPCError } from "@orpc/server";
import { listSpaceRuns } from "../threads/runs.js";
import type { RouterContext } from "./context.js";

/** What the Today screen reads. */
export function homeRoutes(ctx: RouterContext) {
  const { deps, authed, newsEnabled } = ctx;
  return {
    home: {
      runs: authed.home.runs.handler(async ({ context }) => ({
        runs: await listSpaceRuns(deps.prisma, context.actor, "active", undefined, undefined, true),
      })),
      news: newsEnabled.home.news.handler(async ({ context, input }) => {
        if (!deps.homeNews) throw new ORPCError("NOT_FOUND");
        const startedAt = Date.now();
        const items = await deps.homeNews.about(context.actor.userId, input.place);
        return { items: (await deps.shortHeadlines?.(context.actor, items, startedAt)) ?? items };
      }),
    },
  };
}
