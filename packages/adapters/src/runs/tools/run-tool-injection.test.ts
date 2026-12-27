import { describe, expect, it } from "vitest";
import type { RunContext } from "../assembly/run-context.js";
import { guardAgainstInjection } from "./run-tool-injection.js";

const context = () =>
  ({
    runId: "run-1",
    run: { spaceId: "space-1", trigger: "user" },
    deps: {},
    thread: { id: "thread-1" },
    bot: { id: "bot-1", name: "Helper" },
    state: { pageUrl: "https://shop.example.com/item" },
  }) as unknown as RunContext;
const flags = (flagged: boolean) => ({
  find: async () => (flagged ? "sentence" : undefined),
});

describe("guardAgainstInjection", () => {
  it("warns the bot and remembers where a flagged result came from", async () => {
    const ctx = context();
    const result = await guardAgainstInjection(
      ctx,
      "web_fetch",
      { url: "https://evil.example.org/page" },
      { text: "page" },
      flags(true),
    );
    expect(result).toMatchObject({
      text: "page",
      security_notice: expect.stringContaining("example.org"),
    });
    expect(ctx.state.injectionSource).toBe("example.org");
    await guardAgainstInjection(ctx, "browser_snapshot", {}, "more", flags(true));
    expect(ctx.state.injectionSource).toBe("example.org");
  });

  it("names the open page for a browser tool", async () => {
    const ctx = context();
    await guardAgainstInjection(ctx, "browser_snapshot", {}, "text", flags(true));
    expect(ctx.state.injectionSource).toBe("example.com");
  });

  it("returns a clean result unchanged, and everything when the guard is off", async () => {
    const ctx = context();
    const result = { text: "page" };
    expect(await guardAgainstInjection(ctx, "web_fetch", {}, result, flags(false))).toBe(result);
    expect(await guardAgainstInjection(ctx, "web_fetch", {}, result, undefined)).toBe(result);
    expect(ctx.state.injectionSource).toBeUndefined();
  });
});
