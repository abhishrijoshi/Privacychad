import type { HumanCheckMessage } from "@rakazo/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HumanCheckTokens } from "./human-check.js";

const passed = (token: string): HumanCheckMessage => ({
  source: "human-check",
  state: "passed",
  token,
});
const says = (state: "failed" | "shown" | "hidden"): HumanCheckMessage => ({
  source: "human-check",
  state,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("hands each token out once, and loads the check again for the next", async () => {
  const reload = vi.fn();
  const tokens = new HumanCheckTokens(reload);
  tokens.receive(passed("one"));
  expect(await tokens.take()).toBe("one");
  expect(reload).not.toHaveBeenCalled();
  const next = tokens.take();
  expect(reload).toHaveBeenCalledOnce();
  tokens.receive(passed("two"));
  expect(await next).toBe("two");
});

it("uses a fresher token over an expired one", async () => {
  const tokens = new HumanCheckTokens(vi.fn());
  tokens.receive(passed("old"));
  tokens.receive(passed("new"));
  expect(await tokens.take()).toBe("new");
});

it("gives up on a check that fails or never answers, and tries again when asked", async () => {
  const reload = vi.fn();
  const tokens = new HumanCheckTokens(reload);
  const failed = tokens.take();
  tokens.receive(says("failed"));
  expect(await failed).toBeNull();
  const silent = tokens.take();
  expect(reload).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await silent).toBeNull();
});

it("gives the person time once a box is shown", async () => {
  const tokens = new HumanCheckTokens(vi.fn());
  const taken = tokens.take();
  tokens.receive(says("shown"));
  await vi.advanceTimersByTimeAsync(60_000);
  tokens.receive(passed("clicked"));
  expect(await taken).toBe("clicked");
});

it("ends the wait when the form closes", async () => {
  const tokens = new HumanCheckTokens(vi.fn());
  const taken = tokens.take();
  tokens.stop();
  expect(await taken).toBeNull();
});
