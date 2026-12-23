import type { PrivacyActivityPage } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { hiddenForBot } from "./swipe-privacy";

const request = (id: string, botName: string, fake?: string) => ({
  id,
  createdAt: "2026-12-23T00:00:00Z",
  botName,
  provider: "anthropic",
  model: "model",
  host: "api.example.test",
  swaps: fake ? [{ kind: "email", masked: "a•••@x.test", fake }] : [],
});

it("reads past other bots' requests to find this bot's hidden details", async () => {
  // A busy other bot fills the first pages; this bot's swap is on the third.
  const pages: PrivacyActivityPage[] = [
    { items: [request("a1", "Other", "f1")], nextCursor: "a1" },
    { items: [request("a2", "Other")], nextCursor: "a2" },
    { items: [request("a3", "Mine", "f2"), request("a4", "Mine", "f2")], nextCursor: null },
  ];
  const cursors: Array<string | undefined> = [];
  const read = await hiddenForBot("Mine", async (cursor) => {
    cursors.push(cursor);
    return pages[cursors.length - 1]!;
  });
  expect(read).toEqual({ swaps: [expect.objectContaining({ fake: "f2" })], partial: false });
  expect(cursors).toEqual([undefined, "a1", "a2"]);
});

it("says when it stopped before the end of the log", async () => {
  const read = await hiddenForBot("Mine", async (cursor) => ({
    items: [request(`r${cursor ?? 0}`, "Other")],
    nextCursor: `${Number(cursor ?? 0) + 1}`,
  }));
  expect(read).toEqual({ swaps: [], partial: true });
});
