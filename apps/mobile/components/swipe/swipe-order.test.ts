import { describe, expect, it } from "vitest";
import type { MobileMessage } from "../../lib/api/mobile-types";
import type { SwipeBot } from "./swipe-order";
import { botMood, keepOrder, latestExchange, swipeOrder } from "./swipe-order";

const bot = (id: string, threadStatus: SwipeBot["threadStatus"], updatedAt: string): SwipeBot =>
  ({ id, name: id, preview: "", color: "#000000", threadStatus, updatedAt }) as SwipeBot;

describe("swipe feed order", () => {
  it("puts bots waiting on the person first, then working, then the newest", () => {
    const order = swipeOrder([
      bot("old", "completed", "2026-12-01T00:00:00Z"),
      bot("busy", "running", "2026-12-02T00:00:00Z"),
      bot("new", "completed", "2026-12-20T00:00:00Z"),
      bot("ask", "waiting_input", "2026-11-01T00:00:00Z"),
      bot("broke", "failed", "2026-12-21T00:00:00Z"),
    ]).map((item) => item.id);
    expect(order).toEqual(["ask", "busy", "broke", "new", "old"]);
  });

  it("leaves archived bots out and keeps the input untouched", () => {
    const input = [{ ...bot("gone", "running", "2026-12-01"), archivedAt: "2026-12-02" }];
    expect(swipeOrder(input)).toEqual([]);
    expect(input).toHaveLength(1);
  });

  it("keeps a stopped bot's card where it was while the feed stays open", () => {
    const opened = keepOrder(null, [
      bot("busy", "running", "2026-12-20T00:00:00Z"),
      bot("ask", "waiting_input", "2026-12-01T00:00:00Z"),
      bot("done", "completed", "2026-12-21T00:00:00Z"),
    ]);
    expect(opened.map((item) => item.id)).toEqual(["ask", "busy", "done"]);

    // The person stops "busy" from its card: it is cancelled now, and stays second.
    const afterStop = keepOrder(
      opened.map((item) => item.id),
      [
        bot("busy", "cancelled", "2026-12-22T00:00:00Z"),
        bot("ask", "waiting_input", "2026-12-01T00:00:00Z"),
        bot("done", "completed", "2026-12-21T00:00:00Z"),
      ],
    );
    expect(afterStop.map((item) => [item.id, botMood(item)])).toEqual([
      ["ask", "needs_you"],
      ["busy", "stopped"],
      ["done", "done"],
    ]);
  });

  it("drops bots that left and adds new ones at the end, in feed order", () => {
    const order = keepOrder(
      ["a", "b", "c"],
      [
        bot("c", "completed", "2026-12-01"),
        { ...bot("b", "running", "2026-12-01"), archivedAt: "2026-12-02" },
        bot("a", "completed", "2026-12-01"),
        bot("later", "completed", "2026-12-03"),
        bot("asks", "waiting_input", "2026-12-02"),
      ],
    );
    expect(order.map((item) => item.id)).toEqual(["a", "c", "asks", "later"]);
  });

  it("reads a takeover as needing the person", () => {
    expect(botMood({ threadStatus: "waiting_takeover" })).toBe("needs_you");
  });
});

describe("latest exchange", () => {
  const message = (role: "user" | "bot", blocks: unknown[]) =>
    ({ id: `${role}-${Math.random()}`, role, blocks }) as unknown as MobileMessage;

  it("takes the last ask, the last answer after it, and the steps since", () => {
    const latest = latestExchange([
      message("user", [{ kind: "text", text: "first ask" }]),
      message("bot", [{ kind: "text", text: "first answer" }]),
      message("user", [{ kind: "text", text: "book a table" }]),
      message("bot", [
        { kind: "steps", steps: [{ label: "Searched the web", count: 2 }] },
        { kind: "text", text: "Booked for 8 PM." },
      ]),
    ]);
    expect(latest).toEqual({
      asked: "book a table",
      answer: "Booked for 8 PM.",
      steps: ["Searched the web ×2"],
    });
  });

  it("has no answer while the bot has not replied", () => {
    expect(latestExchange([message("user", [{ kind: "text", text: "hi" }])])).toEqual({
      asked: "hi",
      steps: [],
    });
  });
});
