import { describe, expect, it, vi } from "vitest";
import type { RunContext } from "../runs/assembly/run-context.js";
import {
  appSuggestionFor,
  dismissAppSuggestion,
  suggestionSite,
  suggestionText,
} from "./app-suggestions.js";

function ctx(
  user: { labs: string[]; appSuggestionsDismissed: string[] },
  routineId: string | null,
) {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(user),
      update: vi.fn().mockResolvedValue({}),
    },
    message: { findUnique: vi.fn().mockResolvedValue({ searchTokens: [] }) },
    run: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue({ id: "earlier" }),
    },
    usageRecord: { aggregate: vi.fn().mockResolvedValue({ _sum: { totalTokens: 48_000 } }) },
  };
  return {
    prisma,
    ctx: {
      deps: { prisma },
      run: { userId: "u", routineId, sourceMessageId: "m" },
      runId: "r",
      bot: { id: "b" },
      state: {},
    } as unknown as RunContext,
  };
}

describe("app suggestions", () => {
  it("names the site without www", () => {
    expect(suggestionSite("WWW.LinkedIn.com.")).toBe("linkedin.com");
  });

  it("asks for an offer that still needs the person's yes", () => {
    const text = suggestionText("linkedin.com", 48_000);
    expect(text).toContain("about 48k tokens");
    expect(text).toContain("connect_app, which asks them first");
    expect(text).toContain("dismiss_app_suggestion");
  });

  it("offers once per run for a scheduled task with Recommendations on", async () => {
    const { ctx: run } = ctx({ labs: [], appSuggestionsDismissed: [] }, "routine-1");
    expect(await appSuggestionFor(run, "www.linkedin.com")).toContain("linkedin.com");
    expect(await appSuggestionFor(run, "www.linkedin.com")).toBeUndefined();
  });

  it("stays quiet when Recommendations is off, the site was dismissed, or the task is new", async () => {
    expect(
      await appSuggestionFor(
        ctx({ labs: ["no_recommendations"], appSuggestionsDismissed: [] }, "routine-1").ctx,
        "linkedin.com",
      ),
    ).toBeUndefined();
    expect(
      await appSuggestionFor(
        ctx({ labs: [], appSuggestionsDismissed: ["linkedin.com"] }, "routine-1").ctx,
        "www.linkedin.com",
      ),
    ).toBeUndefined();
    expect(
      await appSuggestionFor(
        ctx({ labs: [], appSuggestionsDismissed: [] }, null).ctx,
        "linkedin.com",
      ),
    ).toBeUndefined();
  });

  it("saves a dismissal once", async () => {
    const { ctx: run, prisma } = ctx({ labs: [], appSuggestionsDismissed: ["a.com"] }, null);
    expect(await dismissAppSuggestion(run, "www.LinkedIn.com")).toEqual({
      ok: true,
      site: "linkedin.com",
    });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "u" },
      data: { appSuggestionsDismissed: ["a.com", "linkedin.com"] },
    });
    expect(await dismissAppSuggestion(run, "not a site")).toHaveProperty("error");
  });
});
