import type { ComputerRef, PageBrowserResult } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { pseudonymMapFor } from "../../privacy/privacy-config.js";
import { actCovered, observeCovered } from "./run-screen-cover.js";

const computer = {} as ComputerRef;
const observation = { frameId: "f1" };

function setup(runId: string, replies: Array<PageBrowserResult | Error>, details = true) {
  if (details) pseudonymMapFor(runId, "redact").pseudonymize("call 98765 43210");
  const steps: string[] = [];
  const pageBrowser = vi.fn(async (_: unknown, request: { command: string }) => {
    steps.push(request.command);
    const reply = replies.shift() ?? { ok: true, missed: false };
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const observe = vi.fn(async () => {
    steps.push("capture");
    return observation;
  });
  const act = vi.fn(async (_: unknown, request: { observe?: boolean }) => {
    steps.push(`act observe=${request.observe}`);
    return { completed: 1, ...(request.observe ? { observation } : {}) };
  });
  const ctx = {
    runId,
    context: { signal: new AbortController().signal },
    deps: { sandbox: { pageBrowser, observe, act } },
  } as unknown as Parameters<typeof observeCovered>[0];
  return { ctx, steps, observe, pageBrowser };
}

const ok = { ok: true, missed: false };

describe("screenshots for the model", () => {
  it("are taken between covering and uncovering the run's real details", async () => {
    const { ctx, steps, pageBrowser } = setup("cover-1", []);
    expect(await observeCovered(ctx, computer)).toBe(observation);
    expect(steps).toEqual(["cover", "capture", "uncover"]);
    const { patterns } = pageBrowser.mock.calls[0]![1] as unknown as {
      patterns: Array<{ source: string; cased?: boolean }>;
    };
    const finds = (text: string) =>
      patterns.some(({ source, cased }) => new RegExp(source, cased ? "u" : "iu").test(text));
    expect(finds("+91 98765-43210")).toBe(true);
    expect(finds("12345 67890")).toBe(false);
  });

  it("are plain while the run has nothing to hide", async () => {
    const { ctx, steps } = setup("cover-2", [], false);
    expect(await observeCovered(ctx, computer)).toBe(observation);
    expect(steps).toEqual(["capture"]);
  });

  it("are withheld when a detail shows both times, and taken when the second try is clean", async () => {
    const missed = { ok: true, missed: true };
    const bad = setup("cover-3", [ok, missed, ok, missed]);
    expect(await observeCovered(bad.ctx, computer)).toEqual({
      error: expect.stringContaining("browser_snapshot"),
    });
    const good = setup("cover-4", [ok, missed]);
    expect(await observeCovered(good.ctx, computer)).toBe(observation);
  });

  it.each([
    ["another window", { ok: false, reason: "other_window" }, "window other than the browser"],
    ["an open menu", { ok: false, reason: "menu" }, "dropdown or menu"],
    ["a computer out of memory", { ok: false, reason: "out_of_memory" }, "out of memory"],
    ["a computer without the step", new Error("page browser failed: 400"), "could not be covered"],
  ])("are never captured with %s", async (_, reply, message) => {
    const { ctx, observe } = setup(`cover-${message}`, [reply, reply, reply, reply]);
    expect(await observeCovered(ctx, computer)).toEqual({
      error: expect.stringContaining(message),
    });
    expect(observe).not.toHaveBeenCalled();
  });

  it("are withheld when the check afterwards does not confirm", async () => {
    const { ctx } = setup("cover-5", [ok, { ok: true }, ok, new Error("gone")]);
    expect(await observeCovered(ctx, computer)).toHaveProperty("error");
  });

  it("uncover the page even when the capture fails", async () => {
    const { ctx, steps, observe } = setup("cover-6", []);
    observe.mockRejectedValueOnce(new Error("capture failed"));
    await expect(observeCovered(ctx, computer)).rejects.toThrow("capture failed");
    expect(steps).toEqual(["cover", "uncover"]);
  });

  it("after an action are never the action's own uncovered one", async () => {
    const { ctx, steps } = setup("cover-7", []);
    const request = { actions: [], observe: true };
    expect(await actCovered(ctx, computer, request)).toEqual({ completed: 1, observation });
    expect(steps).toEqual(["act observe=false", "cover", "capture", "uncover"]);
    const menu = { ok: false, reason: "menu" };
    const withheld = setup("cover-8", [menu, menu]);
    expect(await actCovered(withheld.ctx, computer, request)).toEqual({
      completed: 1,
      withheld: expect.stringContaining("dropdown or menu"),
    });
  });
});
