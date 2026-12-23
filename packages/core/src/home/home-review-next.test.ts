import { describe, expect, it } from "vitest";
import { homeReviewId, nextHomeReview } from "./home-review-next.js";
import type { HomeTask } from "./home-tasks.js";

const task = (patch: Partial<HomeTask>): HomeTask => ({
  key: "run:1",
  state: "needs_you",
  title: "Find a kurta",
  priority: "normal",
  botId: "ada",
  botName: "Ada",
  groupId: null,
  ticketId: null,
  runId: "1",
  waitingMessageId: "ask-1",
  progress: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...patch,
});
const first = task({});
const answered = new Set([homeReviewId(first)]);
const next = (needsYou: HomeTask[], working: HomeTask[] = [], last = first) =>
  nextHomeReview({ needsYou, working }, last, answered);

describe("the next review", () => {
  it("is the same agent's next question before anyone else's", () => {
    const other = task({ key: "run:9", runId: "9", botId: "bo", waitingMessageId: "ask-9" });
    const again = task({ waitingMessageId: "ask-2" });
    expect(next([other, again])).toBe(again);
    const newRun = task({ key: "run:2", runId: "2", waitingMessageId: "ask-3" });
    expect(next([other, newRun])).toBe(newRun);
    expect(next([first, other])).toBe(other);
  });

  it("waits while that agent works, also before the list has caught up", () => {
    expect(next([first])).toBe("working");
    expect(next([], [task({ state: "working", waitingMessageId: null })])).toBe("working");
  });

  it("is over when that agent stopped, whatever others do", () => {
    expect(next([])).toBe("over");
    expect(next([], [task({ key: "run:9", runId: "9", botId: "bo" })])).toBe("over");
    const checked = task({ key: "ticket:1", ticketId: "1", waitingMessageId: null });
    expect(next([], [task({})], checked)).toBe("over");
  });
});
