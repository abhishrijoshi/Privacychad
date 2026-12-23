import type { AgentRuntime, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import type { Actor, HomeNewsItem } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { createShortHeadlines } from "./short-headlines.js";

const actor = { userId: "user-1", spaceId: "space-1" } as Actor;
const long = (name: string) => `${name} orders a safety inspection of nine city roads within weeks`;
const item = (title: string): HomeNewsItem => ({
  id: title,
  title,
  source: "The Post",
  url: "https://example.com/",
  publishedAt: null,
});

function setup(answer: (titles: string[]) => string | Promise<string>, answerWithinMs?: number) {
  const run = vi.fn(async function* (request: { prompt: string }) {
    const titles = (JSON.parse(request.prompt) as { headlines: string[] }).headlines;
    yield { type: "done", text: await answer(titles) } as AgentRuntimeEvent;
  });
  const shorten = createShortHeadlines({
    prisma: { bot: { findFirst: async () => ({ id: "bot-1" }) } } as unknown as PrismaClient,
    runtime: {
      describe: () => ({ capabilities: { compaction: true } }),
      run,
    } as unknown as AgentRuntime,
    resolveModel: async () => ({ provider: "test", id: "model" }) as never,
    answerWithinMs,
  });
  return {
    run,
    shorten: (as: Actor, items: HomeNewsItem[]) => shorten(as, items, Date.now()),
  };
}
const json = (headlines: string[]) => `Here:\n${JSON.stringify({ headlines })}`;

describe("short headlines", () => {
  it("shortens long ones once, keeps the full words beside them, and leaves short ones", async () => {
    const { run, shorten } = setup((titles) => json(titles.map(() => "Court orders road checks")));
    const items = [item(long("Court")), item("Bridge opens")];
    const expected = [
      { ...items[0], title: "Court orders road checks", fullTitle: long("Court") },
      items[1],
    ];
    expect(await shorten(actor, items)).toEqual(expected);
    expect(await shorten(actor, items)).toEqual(expected);
    expect(run).toHaveBeenCalledOnce();
  });

  it.each([
    ["the wrong number of lines", () => json(["One", "Two"])],
    ["no JSON", () => "Sorry"],
    ["a longer line", () => json([`${long("Court")} and then some more`])],
    ["an empty line", () => json([" "])],
    [
      "a failure",
      () => {
        throw new Error("model down");
      },
    ],
  ])("keeps the headline after %s", async (_name, answer) => {
    const items = [item(long("Court"))];
    const { run, shorten } = setup(answer);
    expect(await shorten(actor, items)).toEqual(items);
    // Not paid for again on the next look.
    expect(await shorten(actor, items)).toEqual(items);
    expect(run).toHaveBeenCalledOnce();
  });

  it("never shows one person what another's model wrote", async () => {
    const { run, shorten } = setup(() => json(["Court orders road checks"]));
    const items = [item(long("Court"))];
    await shorten(actor, items);
    await shorten({ ...actor, userId: "user-2" }, items);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("does not hold the news up for a slow model, and is short the next time", async () => {
    const answer = deferred<string>();
    const { run, shorten } = setup(() => answer.promise, 5);
    const items = [item(long("Court"))];
    expect(await shorten(actor, items)).toEqual(items);
    expect(await shorten(actor, items)).toEqual(items);
    answer.resolve(json(["Court orders road checks"]));
    await vi.waitFor(async () =>
      expect((await shorten(actor, items))[0]?.title).toBe("Court orders road checks"),
    );
    expect(run).toHaveBeenCalledOnce();
  });
});
