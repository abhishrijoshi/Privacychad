import { deferred, flush } from "@rakazo/core/test-async";
import { expect, it, vi } from "vitest";
import { createTurns, pictureInterval, tabsInterval } from "./screens-refresh";

it("only keeps asking for the screens an agent works on, and less often after a failure", () => {
  const working = { open: true, state: "working" } as const;
  const fresh = pictureInterval(working, null);
  expect(fresh).toBe(15_000);
  expect(pictureInterval(working, new Error("offline"))).toBeGreaterThan(Number(fresh));
  const refused = Object.assign(new Error("gone"), { status: 404 });
  expect(pictureInterval(working, refused)).toBe(false);
  expect(pictureInterval({ open: false, state: "working" }, false)).toBe(false);
  expect(pictureInterval({ open: true, state: "needs_you" }, false)).toBe(false);
  expect(pictureInterval({ open: true, state: "idle" }, false)).toBe(false);
  expect(tabsInterval([{ state: "idle" }, { state: "needs_you" }])).toBe(false);
  expect(tabsInterval([{ state: "idle" }, working])).toBe(30_000);
});

it("reads a few at a time, in order, and drops one that stopped waiting", async () => {
  const inTurn = createTurns(2);
  const signal = new AbortController().signal;
  const reads = [deferred<string>(), deferred<string>(), deferred<string>()];
  const started = reads.map((read) => vi.fn(() => read.promise));
  const [first, second] = [inTurn(started[0]!, signal), inTurn(started[1]!, signal)];
  const left = new AbortController();
  const dropped = vi.fn(async () => "never");
  const leaving = inTurn(dropped, left.signal);
  const third = inTurn(started[2]!, signal);
  left.abort();
  await expect(leaving).rejects.toThrow();
  expect(started[2]).not.toHaveBeenCalled();

  reads[0]!.reject(new Error("offline"));
  await expect(first).rejects.toThrow("offline");
  await flush();
  expect(started[2]).toHaveBeenCalledOnce();
  reads[1]!.resolve("two");
  reads[2]!.resolve("three");
  expect(await Promise.all([second, third])).toEqual(["two", "three"]);
  expect(dropped).not.toHaveBeenCalled();
  expect(await inTurn(async () => "after", signal)).toBe("after");
});
